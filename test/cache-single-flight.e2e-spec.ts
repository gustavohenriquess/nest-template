/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import request from 'supertest';
import * as argon2 from 'argon2';
import { type INestApplication } from '@nestjs/common';
import { CacheService } from '@/core/cache/cache.service';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { GetRolesUseCase } from '@/roles/application/use-cases/get-roles.use-case';
import { E2EHelper } from './utils/e2e-helper';
import { waitFor } from './utils/wait-for';

// The config is read when AppModule is imported, so turn the cache on (against
// the disposable redis-test service from test/.env.e2e) before any import runs
vi.hoisted(() => {
  process.env.CACHE_ENABLED = 'true';
});

// Two app instances on the same Redis, as two replicas behind a load balancer
describe('Cache single-flight (e2e)', () => {
  const helpers = [new E2EHelper(), new E2EHelper()];
  let apps: INestApplication[];
  let token: string;

  const redisOf = (app: INestApplication) => app.get(CacheService).getClient()!;
  const executions = () =>
    apps.map((app) => vi.spyOn(app.get(GetRolesUseCase), 'execute'));
  const getRoles = (app: INestApplication) =>
    request(app.getHttpServer() as never)
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    apps = [await helpers[0].bootstrap(), await helpers[1].bootstrap()];
    // Commands fail at once until connected (enableOfflineQueue: false)
    await Promise.all(
      apps.map((app) =>
        waitFor(() =>
          Promise.resolve(redisOf(app).status === 'ready' ? true : null),
        ),
      ),
    );

    const prisma = apps[0].get(PrismaService);
    const password = 'StrongPassword123!';
    await prisma.user.deleteMany({ where: { email: 'cache_sf@example.com' } });
    await prisma.user.create({
      data: {
        email: 'cache_sf@example.com',
        name: 'Cache Admin',
        password: await argon2.hash(password),
        status: 'ACTIVE',
        roles: {
          connectOrCreate: {
            where: { name: 'ADMIN' },
            create: { name: 'ADMIN' },
          },
        },
      },
    });
    const login = await request(apps[0].getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: 'cache_sf@example.com', password });
    token = login.body.data.accessToken;
  });

  beforeEach(async () => {
    // A new namespace version is a cold cache for 'roles'
    await apps[0].get(CacheService).incrementNamespaceVersion('roles');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await Promise.all(helpers.map((helper) => helper.teardown()));
  });

  it('should query the database once for a burst of 30 across two instances', async () => {
    const spies = executions();

    const responses = await Promise.all(
      Array.from({ length: 30 }, (_, i) => getRoles(apps[i % 2])),
    );

    const calls = spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
    expect(calls).toBe(1);
    responses.forEach((res) => expect(res.status).toBe(200));
    const bodies = responses.map((res) => JSON.stringify(res.body.data));
    expect(new Set(bodies).size).toBe(1);
  });

  it('should answer from the database in under 1s when Redis is down', async () => {
    const app = apps[1];
    redisOf(app).disconnect();
    const [spy] = executions().slice(1);

    const started = Date.now();
    const res = await getRoles(app);
    const elapsed = Date.now() - started;

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(elapsed).toBeLessThan(1000);
  });
});
