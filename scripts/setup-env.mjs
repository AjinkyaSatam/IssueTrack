import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const api = fileURLToPath(new URL('../apps/api/.env', import.meta.url));
if (!existsSync(api)) {
  const example = readFileSync(new URL('../apps/api/.env.example', import.meta.url), 'utf8');
  writeFileSync(api, example.replace('replace-with-a-random-secret-of-at-least-32-characters', randomBytes(48).toString('hex')));
  console.log('Created apps/api/.env with a random local signing secret.');
} else console.log('Preserved existing apps/api/.env.');
const web = fileURLToPath(new URL('../apps/web/.env', import.meta.url));
if (!existsSync(web)) writeFileSync(web, 'VITE_API_URL=\n');
