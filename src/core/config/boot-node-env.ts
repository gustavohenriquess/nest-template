/**
 * NODE_ENV as the process started with it, read when this module loads.
 * ConfigModule later writes the validated default ('development') into
 * process.env when NODE_ENV is unset, so checks that must treat unset as
 * production read this value instead of process.env.
 */
export const BOOT_NODE_ENV: string | undefined = process.env.NODE_ENV;
