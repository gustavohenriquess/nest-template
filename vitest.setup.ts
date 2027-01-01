import 'reflect-metadata';

// Unit tests never call the real Have I Been Pwned
process.env.PASSWORD_BREACH_CHECK_ENABLED ??= 'false';
