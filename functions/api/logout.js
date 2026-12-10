import { json, setCookie } from '../_lib.js';
export async function onRequestPost() {
  return json({ ok: true }, 200, { 'set-cookie': setCookie('', 0) });
}
