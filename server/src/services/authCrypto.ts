import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { HttpError } from './httpError.js';

let passwordJobs = 0;

async function passwordKey(password: string, salt: string): Promise<Buffer> {
  if (passwordJobs >= 3) throw new HttpError(429, 'Too many sign-in attempts. Try again shortly.');
  passwordJobs++;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(
        password,
        salt,
        64,
        { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
        (error, key) => {
          if (error) reject(error);
          else resolve(key);
        }
      );
    });
  } finally {
    passwordJobs--;
  }
}

// Node's built-in scrypt provides salted, memory-hard password hashing.
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await passwordKey(password, salt)).toString('hex')}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':');
  if (!/^[a-f0-9]{32}$/.test(salt ?? '') || !/^[a-f0-9]{128}$/.test(key ?? '')) return false;
  return timingSafeEqual(await passwordKey(password, salt), Buffer.from(key, 'hex'));
}
