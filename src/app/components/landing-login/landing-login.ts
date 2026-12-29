import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../services/auth.service';
import { detectActiveBackend, getApiBase } from '../../services/api-config';

@Component({
  selector: 'app-landing-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './landing-login.html',
  styleUrl: './landing-login.css',
})
export class LandingLoginComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);

  busy = signal(false);
  showPassword = signal(false);
  rememberMe = signal(true);

  // Form fields
  username = '';
  password = '';

  errorMessage = signal<string | null>(null);
  successMessage = signal<string | null>(null);

  // Google OAuth state
  googleLoading = signal(true);
  googleBusy = signal(false);
  googleReady = signal(false);

  private popup: Window | null = null;
  private poll?: ReturnType<typeof setInterval>;
  private backendOrigin = '';

  async ngOnInit(): Promise<void> {
    window.addEventListener('message', this.onGoogleMessage);
    try {
      await detectActiveBackend();
      const res = await fetch(`${getApiBase()}/config/google-client-id`, {
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) {
        const config = await res.json();
        if (config.configured) {
          this.backendOrigin = new URL(getApiBase(), window.location.origin).origin;
          this.googleReady.set(true);
        }
      }
    } catch {
      this.errorMessage.set('Chưa kết nối được máy chủ.');
    } finally {
      this.googleLoading.set(false);
    }
  }

  ngOnDestroy(): void {
    window.removeEventListener('message', this.onGoogleMessage);
    if (this.poll) clearInterval(this.poll);
    if (this.popup && !this.popup.closed) this.popup.close();
  }

  togglePassword(): void {
    this.showPassword.update((v) => !v);
  }

  async onLogin() {
    if (this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set(null);
    try {
      await this.auth.login(this.username, this.password, this.rememberMe());
    } catch (e: any) {
      this.errorMessage.set(e.message);
    } finally {
      this.busy.set(false);
    }
  }

  openGoogleLogin(): void {
    if (!this.googleReady() || this.googleBusy()) {
      // If backend Google OAuth not yet configured, provide helpful hint
      if (!this.googleReady()) {
        alert(
          'Máy chủ Google OAuth đang khởi động hoặc chưa cấu hình. Bạn có thể đăng nhập trực tiếp bằng MSSV / Email UEL ở khung bên trên!',
        );
        return;
      }
      return;
    }

    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.googleBusy.set(true);

    this.popup = window.open(
      `${getApiBase()}/auth/google/start?origin=${encodeURIComponent(window.location.origin)}`,
      'ISTimesGoogleSignIn',
      'popup=yes,width=1000,height=740',
    );

    if (!this.popup) {
      this.googleBusy.set(false);
      this.errorMessage.set(
        'Trình duyệt đã chặn cửa sổ đăng nhập. Vui lòng cho phép cửa sổ bật lên và thử lại.',
      );
      return;
    }

    this.poll = setInterval(() => {
      if (this.popup?.closed) {
        clearInterval(this.poll);
        this.googleBusy.set(false);
      }
    }, 500);
  }

  private readonly onGoogleMessage = async (event: MessageEvent): Promise<void> => {
    if (
      !this.popup ||
      event.source !== this.popup ||
      event.origin !== this.backendOrigin ||
      event.data?.type !== 'ISTIMES_GOOGLE_AUTH'
    )
      return;

    if (this.poll) clearInterval(this.poll);
    this.popup.close();
    this.popup = null;
    this.googleBusy.set(false);

    try {
      if (event.data.error) throw new Error(event.data.error);
      await this.auth.accept(event.data.token, this.rememberMe());
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Đăng nhập Google thất bại.');
    }
  };
}
