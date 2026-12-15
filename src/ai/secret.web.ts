/** В веб-версии ключ держится только в памяти страницы и пропадает при перезагрузке: браузер не даёт надёжного защищённого хранилища. */
let mem = '';

export const secretsPersist = false;

export async function loadKey(): Promise<string> {
  return mem;
}

export async function saveKey(v: string): Promise<boolean> {
  mem = v;
  return true;
}
