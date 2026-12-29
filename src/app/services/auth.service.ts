import { Injectable, signal } from '@angular/core';
import { getApiBase } from './api-config';
const key = 'istimes.session.v2';
@Injectable({ providedIn: 'root' })
export class AuthService {
  token = signal(sessionStorage.getItem(key) || localStorage.getItem(key) || '');
  async request(path: string, body?: unknown, token = this.token()) {
    let res: Response;
    try {
      res = await fetch(getApiBase() + '/' + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw Error('Mất kết nối. Hãy tải lại để kiểm tra trước khi thử lại.');
    }
    if (
      (res.status === 401 || (res.status === 403 && path === 'state')) &&
      token &&
      token === this.token()
    )
      this.clear();
    const data = await res.json().catch(() => null);
    if (!res.ok || !data)
      throw Error(data?.message || 'Máy chủ chưa phản hồi đúng. Vui lòng thử lại.');
    return data;
  }
  async login(username: string, password: string, remember: boolean) {
    const { token } = await this.request('auth/login', { username, password }, '');
    await this.accept(token, remember);
  }
  async accept(token: string, remember: boolean) {
    await this.request('auth/me', undefined, token);
    this.clear();
    (remember ? localStorage : sessionStorage).setItem(key, token);
    this.token.set(token);
  }
  clear() {
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
    this.token.set('');
  }
  async logout() {
    try {
      await this.request('auth/logout', {});
    } finally {
      this.clear();
    }
  }
}
