// @ts-check
import eslint from '@eslint/js';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Imports that climb folders must use the @/ alias (naming-conventions.md);
// ./ stays allowed. Every no-restricted-imports block below repeats this
// pattern, because a later block replaces the rule options instead of merging.
const noParentImports = {
  group: ['..', '../*', '../**'],
  message: 'Use the @/ alias instead of ../ relative imports.',
};

export default tseslint.config(
  {
    ignores: ['eslint.config.mjs'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  eslintPluginPrettierRecommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.vitest,
      },
      sourceType: 'commonjs',
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      "prettier/prettier": ["error", { endOfLine: "auto" }],
      // With emitDecoratorMetadata the rule leaves imports used in decorated
      // signatures (constructor injection) as value imports
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
  },
  // Controllers declare what each handler returns, so the HTTP contract is explicit
  {
    files: ['src/**/interface/controllers/*.controller.ts'],
    rules: {
      '@typescript-eslint/explicit-function-return-type': ['error', { allowExpressions: true }],
    },
  },
  {
    files: ['src/**/*.ts', 'test/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [noParentImports] }],
    },
  },
  // Module dependencies go one way (ADR 0001, AD-006): Auth -> Users -> core
  // and Roles -> Permissions; Users reuses Role and Permission (Users -> Roles).
  // The other direction uses domain events.
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [noParentImports, {
          group: ['@/auth/*', '@/users/*', '@/roles/*', '@/permissions/*', '@/health/*'],
          message: 'core must not import feature modules (ADR 0001, AD-006).',
        }],
      }],
    },
  },
  {
    files: ['src/users/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [noParentImports, {
          group: ['@/auth/*'],
          message: 'Users must not import Auth; emit a domain event instead (ADR 0001, AD-006).',
        }],
      }],
    },
  },
  // Auth reads users through the USER_AUTH_READER port, not the repository.
  // Specs may wire the Users use cases they exercise
  {
    files: ['src/auth/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [noParentImports, {
          group: ['@/users/domain/repositories/*'],
          message: 'Read users through USER_AUTH_READER (@/users/application/ports).',
        }, {
          group: ['@/users/infrastructure/*', '@/permissions/infrastructure/*'],
          message: 'Auth must not import the infrastructure of Users or Permissions; use their exported ports.',
        }],
      }],
    },
  },
  // Roles reads permissions through the PERMISSION_READER port, not the repository.
  // @/users/infrastructure is already covered by the @/users/* group below
  {
    files: ['src/roles/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [noParentImports, {
          group: ['@/permissions/domain/repositories/*'],
          message: 'Read permissions through PERMISSION_READER (@/permissions/application/ports).',
        }, {
          group: ['@/permissions/infrastructure/*'],
          message: 'Roles must not import the infrastructure of Permissions; use PERMISSION_READER.',
        }, {
          group: ['@/users/*', '@/auth/*'],
          message: 'Roles must not import Users or Auth; the dependency goes Users -> Roles.',
        }],
      }],
    },
  },
  // application/ depends on ports, not on infrastructure (architecture.md D,
  // debt 126). A separate rule, so it does not replace the module patterns
  {
    files: ['src/**/application/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "ImportDeclaration[source.value=/(^@\\/.*\\/infrastructure\\/|^@\\/core\\/cache\\/|^@prisma\\/|^ioredis$|^@nestjs\\/jwt$|^@google-cloud\\/)/]",
        message: 'application/ must not import infrastructure (Prisma, Redis, JWT, GCP); depend on a port.',
      }],
    },
  },
  {
    files: ['src/permissions/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [noParentImports, {
          group: ['@/roles/*', '@/users/*', '@/auth/*'],
          message: 'Permissions must not import Roles, Users or Auth; the dependency goes Roles -> Permissions.',
        }],
      }],
    },
  },
);
