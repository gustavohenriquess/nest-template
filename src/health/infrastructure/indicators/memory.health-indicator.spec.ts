import { HealthIndicatorService } from '@nestjs/terminus';
import { MemoryHealthIndicator } from './memory.health-indicator';

describe('MemoryHealthIndicator', () => {
  const indicator = new MemoryHealthIndicator(new HealthIndicatorService());

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const usage = (heapUsed: number, rss: number) =>
    vi
      .spyOn(process, 'memoryUsage')
      .mockReturnValue({ heapUsed, rss } as NodeJS.MemoryUsage);

  it('should report up, with only the status, while under the threshold', () => {
    usage(100, 200);

    expect(indicator.checkHeap('memory_heap', 100)).toEqual({
      memory_heap: { status: 'up' },
    });
    expect(indicator.checkRSS('memory_rss', 200)).toEqual({
      memory_rss: { status: 'up' },
    });
  });

  it('should report down with the Terminus message over the threshold', () => {
    usage(101, 201);

    expect(indicator.checkHeap('memory_heap', 100)).toEqual({
      memory_heap: {
        status: 'down',
        message: 'Used heap exceeded the set threshold',
      },
    });
    expect(indicator.checkRSS('memory_rss', 200)).toEqual({
      memory_rss: {
        status: 'down',
        message: 'Used rss exceeded the set threshold',
      },
    });
  });
});
