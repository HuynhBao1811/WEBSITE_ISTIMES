import { NgTemplateOutlet } from '@angular/common';
import { rsvpLabel } from './statistics.mjs';
import permissionLabels from './permissions.json';
import { Component, inject, ChangeDetectorRef, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from './services/auth.service';
import {
  entries,
  columns,
  headers,
  time,
  statistics,
  validate,
  emptyRow,
  attendance,
} from './roster';
import type { Html5Qrcode } from 'html5-qrcode';
@Component({
  selector: 'app-portal',
  imports: [FormsModule, NgTemplateOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class Portal implements OnDestroy {
  auth = inject(AuthService);
  cd = inject(ChangeDetectorRef);
  time = time;
  attendance = attendance;
  entries = entries;
  headers = headers;
  columns = columns;
  menu = [
    'Tổng quan',
    'Quản lý đại biểu',
    'Điểm danh',
    'Thống kê đại biểu',
    'Báo cáo thẩm tra',
    'Màn hình trình chiếu',
    'Cài đặt',
  ];
  personal = ['Trang chủ', 'Khai báo', 'Thẻ QR', 'Tài khoản'];
  user: any;
  mine: any;
  rsvpLabel = rsvpLabel;
  rsvpOnly = false;
  rsvpChoice?: boolean;
  rsvpFilter = '';

  config: any = {};
  settings: any = {};
  rows: any[] = [];
  groups: ReturnType<typeof statistics> = [];
  admin = false;
  tab = 0;
  drawer = false;
  busy = false;
  offline = false;
  message = '';
  failed = false;
  search = '';
  filter = '';
  unit = '';
  kind: string | null = '';
  kinds: string[] = [];
  profileFilters: Record<string, string | null> = {};
  extraFilters = entries.filter((field) => field.key !== 'gender');
  showExtraFilters = false;
  page = 0;
  units: string[] = [];
  detail: any;
  reason = '';
  qr = '';
  card: any;
  form: any = {};
  step = 0;
  draftStatus = '';
  confirmed = false;
  preview: any[] = [];
  skipExisting = true;
  importPlan: {
    added: number;
    skipped: number;
    results: { existingId?: string; error?: string; incomplete?: boolean }[];
  } = { added: 0, skipped: 0, results: [] };
  errors: string[] = [];
  adding = false;
  newRow: any = emptyRow();
  code = '';
  scanResult: any;
  scanPopup: 'pending' | 'success' | 'duplicate' | 'error' | null = null;
  scanError = '';
  private popupTimer?: ReturnType<typeof setTimeout>;
  private lastRead?: { code: string; at: number };
  private scanVersion = 0;
  scanner?: Html5Qrcode;
  camera = false;
  scanning = false;
  reports: any[] = [];
  audit: any[] = [];
  admins: any[] = [];
  grant = '';
  permissionOptions = Object.entries(permissionLabels);
  editing = '';
  addingAdmin = false;
  get permissionList() {
    return [...this.selected];
  }
  selected = new Set<string>();
  editGrant(account?: any) {
    this.addingAdmin = false;
    this.editing = account?.email || '';
    this.grant = '';
    this.selected = new Set(account?.permissions || []);
  }
  can(key: string) {
    return this.user?.permissions?.includes(key) === true;
  }
  allowedTab(i: number) {
    if (!this.admin) return true;
    return (
      [
        true,
        this.can('roster') || this.can('qr'),
        this.can('checkin') || this.can('gate'),
        this.can('stats'),
        this.can('reports'),
        this.can('screen'),
        true,
      ][i] === true
    );
  }
  password = '';
  repeat = '';
  submitted = 0;
  summonedCount = 0;
  replacement: any;
  replacementId = '';
  present = 0;
  recent: any[] = [];
  metrics: any[] = [];
  greeting: any;
  latest = '';
  summary: any[] = [];
  private loading = false;
  private poll;
  private debounce?: ReturnType<typeof setTimeout>;
  private pending = Promise.resolve();
  private destroyed = false;
  private version = 0;
  constructor() {
    this.refresh(true);
    this.poll = setInterval(() => {
      if (!this.busy && !this.loading && !document.hidden) this.refresh();
    }, 5000);
  }
  ngOnDestroy() {
    this.resetScan();
    this.clearQR();
    this.destroyed = true;
    clearInterval(this.poll);
    clearTimeout(this.debounce);
    this.stop();
  }
  get bannerTitle(): string {
    return this.config.title.replace(
      /Hồ Chí Minh\s+Khoa Hệ thống Thông tin/i,
      'Hồ\u00a0Chí\u00a0Minh\nKhoa Hệ thống thông tin',
    );
  }

  get navigation() {
    return this.admin ? this.menu : this.personal;
  }
  resetFilters(status = '') {
    this.search = '';
    this.unit = '';
    this.kind = '';
    this.filter = status;
    this.rsvpFilter = '';
    this.profileFilters = {};
    this.showExtraFilters = false;
    this.page = 0;
  }
  get extraFilterCount() {
    return Object.entries(this.profileFilters).filter(
      ([key, value]) => key !== 'gender' && value !== '',
    ).length;
  }
  get filtered() {
    const q = this.search.toLocaleLowerCase().trim();
    const profile = this.can('roster')
      ? Object.entries(this.profileFilters).filter(([, value]) => value !== '')
      : [];
    return this.rows.filter(
      (r) =>
        (!this.unit || r.unit === this.unit) &&
        (!this.rsvpFilter || rsvpLabel(r.rsvp) === this.rsvpFilter) &&
        (this.kind === '' || (r.kind || null) === this.kind) &&
        profile.every(([key, selected]) => {
          const value = r.profile?.[key] ?? (key === 'gender' ? r.gender : undefined);
          if (selected === null) return value == null || value === '';
          if (Array.isArray(value))
            return selected === '__none' ? !value.length : value.includes(selected);
          return value === selected;
        }) &&
        [r.fullName, r.id, r.mssv, r.email].some((x) => x?.toLowerCase().includes(q)) &&
        (!this.filter ||
          {
            summoned: r.summoned,
            submittedSummoned: r.summoned && !!r.submittedAt,
            pendingSummoned: r.summoned && !r.submittedAt,
            missingSummoned: r.summoned && !r.checkedIn,
            submitted: !!r.submittedAt,
            pending: !r.submittedAt,
            arrived: !!r.checkedIn,
            missing: !r.checkedIn,
            incomplete: r.needsIdentity || !r.email || !r.kind,
            review: r.review === 'Cần xác minh',
          }[this.filter]),
    );
  }
  get visible() {
    return this.filtered.slice(this.page * 25, this.page * 25 + 25);
  }
  notify(message: string, failed = false) {
    this.message = message;
    this.failed = failed;
    this.cd.markForCheck();
  }
  async run(fn: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.notify('');
    try {
      await fn();
    } catch (e: any) {
      this.notify(e.message || 'Thao tác không thành công.', true);
    } finally {
      this.busy = false;
      this.cd.markForCheck();
    }
  }
  async refresh(init = false) {
    this.loading = true;
    const v = ++this.version;
    try {
      const data = await this.auth.request('state');
      if (v !== this.version || this.destroyed) return;
      const first = !this.user;
      if (
        !first &&
        (data.user.role !== this.user.role ||
          (this.admin &&
            JSON.stringify(data.user.permissions) !== JSON.stringify(this.user.permissions)))
      ) {
        location.reload();
        return;
      }
      const changedDelegate =
        this.mine?._id !== data.mine?._id || this.mine?.submittedAt !== data.mine?.submittedAt;
      if (changedDelegate) this.rsvpChoice = undefined;
      Object.assign(this, data);
      if (this.admin && this.tab === 2 && !this.config.checkinOpen) {
        if (this.replacement) this.resetScan();
        if (this.camera) await this.stop();
        this.scanResult = null;
        this.code = '';
      }
      this.offline = false;
      if (first || (this.user.role === 'admin' && !this.mine && !this.admin)) {
        this.admin = this.user.role === 'admin';
        if (!first) this.go(0);
      }
      if (first || init) {
        this.settings = { ...this.config };
      }
      if (first || init || changedDelegate) {
        clearTimeout(this.debounce);
        this.step = 0;
        this.confirmed = false;
        this.draftStatus = '';
        this.form = structuredClone({ ...this.mine?.profile, ...this.mine?.draft });
        if (this.mine?.gender) this.form.gender ??= this.mine.gender;
      }
      this.units = [...new Set(this.rows.map((r) => r.unit).filter(Boolean))].sort();
      this.kinds = [...new Set(this.rows.map((r) => r.kind).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'vi'),
      );
      if (this.kind && !this.kinds.includes(this.kind)) this.kind = '';
      if (this.page && this.page * 25 >= this.filtered.length) this.page = 0;
      this.summonedCount = this.rows.filter((r) => r.summoned).length;
      this.submitted = this.rows.filter((r) => r.summoned && r.submittedAt).length;
      this.recent = this.rows
        .filter((r) => r.checkedIn)
        .sort((a, b) => Date.parse(b.arrived) - Date.parse(a.arrived));
      this.present = this.recent.length;
      const total = this.summonedCount;
      this.metrics = [
        ['Triệu tập', total, 'summoned'],
        ['Đã khai báo', this.submitted, 'submittedSummoned'],
        ['Có mặt', this.present, 'arrived'],
        ['Chưa có mặt', total - this.present, 'missingSummoned'],
      ];
      this.groups = data.groups || [];
      const latest = this.recent[0];
      if (latest?.arrived && latest.arrived !== this.latest) {
        this.latest = latest?.arrived;
        this.greeting = latest && Date.now() - Date.parse(latest.arrived) < 9000 ? latest : null;
        setTimeout(() => {
          if (this.greeting === latest) this.greeting = null;
          this.cd.markForCheck();
        }, 5000);
      }
      if (!this.admin && this.tab === 2 && this.mine?.qr !== this.card?.qr) {
        this.clearQR();
        if (this.mine?.qr && !this.busy) await this.showQR(this.mine);
      }
    } catch (e: any) {
      if (v === this.version) {
        this.offline = true;
        if (!this.user) this.notify(e.message, true);
      }
    }
    if (v === this.version) this.loading = false;
    this.cd.markForCheck();
  }
  go(tab: number, filter = '') {
    this.rsvpOnly = false;
    this.rsvpChoice = undefined;
    if (!this.allowedTab(tab)) return;
    this.resetScan();
    this.editGrant();
    this.drawer = false;
    this.stop();
    this.tab = tab;
    this.resetFilters(filter);
    this.detail = null;
    this.clearQR();
    this.notify('');
    window.scrollTo(0, 0);
    if (this.admin && tab === 6) {
      this.settings = { ...this.config };
      this.run(() => this.loadSettings());
    }
    if (this.admin && tab === 4)
      this.run(async () => {
        this.reports = await this.auth.request('reports');
      });
    if (!this.admin && tab === 2 && this.mine?.qr) this.run(() => this.showQR(this.mine));
  }
  toggleRole() {
    if (this.busy || this.user.role !== 'admin' || !this.mine) return;
    this.admin = !this.admin;
    this.go(0);
  }
  async loadSettings() {
    this.audit = this.can('audit') ? await this.auth.request('audit') : [];
    this.admins = this.user.owner ? (await this.auth.request('auth/admins')).admins : [];
  }
  change() {
    if (this.mine?.submittedAt) return;
    clearTimeout(this.debounce);
    this.draftStatus = 'Chưa lưu';
    this.confirmed = false;
    this.debounce = setTimeout(() => {
      const data = structuredClone(this.form);
      this.pending = this.pending.then(async () => {
        if (this.destroyed) return;
        try {
          await this.auth.request('draft', data);
          this.draftStatus = 'Đã lưu nháp';
        } catch {
          this.draftStatus = 'Chưa lưu được bản nháp';
        }
        this.cd.markForCheck();
      });
    }, 850);
  }
  achievement(value: string) {
    const set = new Set(this.form.achievements || []);
    if (set.has(value)) set.delete(value);
    else set.add(value);
    this.form.achievements = [...set];
    this.change();
  }
  nextStep(delta = 1) {
    if (this.step === 3 && delta === 1) this.submit();
    else {
      this.step += delta;
      this.confirmed = false;
      window.scrollTo(0, 0);
    }
  }
  saveRsvp() {
    if (this.rsvpChoice === undefined || this.rsvpChoice === this.mine.rsvp) return;
    this.run(async () => {
      const { rsvp, rsvpAt } = await this.auth.request('rsvp', { rsvp: this.rsvpChoice });
      Object.assign(this.mine, { rsvp, rsvpAt });
      this.rsvpChoice = undefined;
      await this.refresh();
      this.notify('Đã lưu phúc đáp.');
    });
  }
  submit() {
    if (this.mine?.submittedAt) return;
    this.run(async () => {
      clearTimeout(this.debounce);
      await this.pending;
      try {
        await this.auth.request('survey', { ...this.form, rsvp: this.rsvpChoice });
        this.rsvpChoice = undefined;
      } catch (error) {
        await this.refresh();
        throw error;
      }
      await this.refresh();
      this.step = 0;
      this.confirmed = false;
      this.draftStatus = '';
      window.scrollTo(0, 0);
      this.tab = 2;
      if (this.mine?.qr) await this.showQR(this.mine);
      this.notify('Đã lưu phiếu khai báo.');
    });
  }
  clearQR() {
    if (this.qr) URL.revokeObjectURL(this.qr);
    this.qr = '';
    this.card = null;
  }
  showSelected = () => this.showQR(this.detail);
  async showQR(r: any) {
    const token = r.qr || (await this.auth.request('card/' + encodeURIComponent(r.id))).qr;
    const qrModule = await import('qrcode');
    const QR = qrModule.default || qrModule;
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 890;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 720, 890);
    ctx.fillStyle = '#144e8c';
    ctx.textAlign = 'center';
    ctx.font = 'bold 27px Arial';
    ctx.fillText('ĐOÀN KHOA HỆ THỐNG THÔNG TIN', 360, 70);
    ctx.fillStyle = '#f05a22';
    ctx.fillRect(290, 103, 140, 6);
    ctx.fillStyle = '#144e8c';
    ctx.font = 'bold 42px Arial';
    ctx.fillText(r.fullName, 360, 185, 670);
    ctx.font = '30px Arial';
    ctx.fillText(r.unit + '   ·   ' + r.id, 360, 240, 660);
    const img = await QR.toCanvas(token, { width: 510, margin: 4, color: { dark: '#144e8c' } });
    ctx.drawImage(img, 105, 270);
    ctx.font = '24px Arial';
    ctx.fillText('Xuất trình mã tại bàn đón tiếp đại biểu', 360, 824);
    if (this.admin && this.detail?.id !== r.id) return;
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('Không thể tạo thẻ.')))),
    );
    if (this.destroyed || (this.admin ? this.detail?.id !== r.id : this.mine?.qr !== token)) return;
    this.clearQR();
    this.card = r;
    this.qr = URL.createObjectURL(image);
  }
  open(r: any) {
    this.detail = {
      absence: '',
      review: 'Theo danh sách',
      ...r,
      supplement: {},
      missingEmail: !r.email,
      missingMssv: !r.mssv,
    };
    this.reason = '';
    this.clearQR();
    this.notify('');
  }
  toggleSupplement(value: string) {
    const selected = new Set(this.detail.supplement.achievements || []);
    if (selected.has(value)) selected.delete(value);
    else selected.add(value);
    this.detail.supplement.achievements = selected.size ? [...selected] : undefined;
  }
  manage(action: string) {
    this.run(async () => {
      if (action !== 'Lưu thông tin' && !confirm(action + ' · ' + this.detail.id + '?')) return;
      const { id, unit, fullName, review, absence, notes } = this.detail;
      await this.auth.request('manage', {
        id,
        mssv: this.detail.mssv,
        email: this.detail.email,
        kind: this.detail.kind,
        supplement: this.detail.supplement,
        unit,
        fullName,
        review,
        absence,
        notes,
        reason: this.reason,
        action,
      });
      this.detail = null;
      this.clearQR();
      await this.refresh();
      this.notify('Đã cập nhật ' + id);
    });
  }
  file(input: HTMLInputElement) {
    const f = input.files?.[0];
    input.value = '';
    if (f)
      this.run(async () => {
        this.preview = [];
        this.errors = [];
        this.adding = false;
        this.skipExisting = true;
        const rows = await (await import('./excel')).parse(f);
        this.importPlan = await this.auth.request('import-preview', { rows });
        this.preview = rows;
        this.errors = this.importPlan.results.flatMap((r, i) =>
          r.error ? ['Dòng ' + (i + 2) + ' · ' + r.error] : [],
        );
      });
  }
  importRows() {
    this.run(async () => {
      if (this.adding) this.errors = validate([this.newRow], this.rows, true);
      if (this.errors.length) return;
      const result = this.adding
        ? await this.auth.request('delegates', this.newRow)
        : await this.auth.request('import', {
            rows: this.preview,
            skipExisting: this.skipExisting,
            expected: this.importPlan.results.map((r) => r.existingId || null),
          });
      this.preview = [];
      this.adding = false;
      this.newRow = emptyRow();
      await this.refresh();
      this.notify(
        result.id
          ? 'Đã thêm đại biểu ' + result.id + '.'
          : 'Đã nhập ' +
              result.added +
              ' đại biểu.' +
              (result.skipped ? ' Đã bỏ qua ' + result.skipped + ' hồ sơ có sẵn.' : '') +
              (result.assigned ? ' Đã tự cấp ' + result.assigned + ' mã.' : ''),
      );
    });
  }
  export(kind: string, id?: string) {
    this.run(async () => {
      const report = id ? await this.auth.request('reports/' + id) : undefined;
      await (
        await import('./excel')
      ).download(kind, report?.rows || this.filtered, report?.config || this.config, report);
    });
  }
  freeze() {
    this.run(async () => {
      if (!confirm('Chốt bản báo cáo cho toàn bộ danh sách triệu tập tại thời điểm này?')) return;
      await this.auth.request('reports', {});
      this.reports = await this.auth.request('reports');
      this.notify('Đã chốt báo cáo.');
    });
  }
  save(path: string, body: any) {
    this.run(async () => {
      if (path === 'auth/password' && this.password !== this.repeat)
        throw Error('Mật khẩu xác nhận chưa khớp.');
      if (path === 'auth/revoke' && !confirm('Thu hồi quyền quản trị của ' + body.email + '?'))
        return;
      if (path === 'auth/admins' && !confirm('Cấp quyền quản trị cho ' + body.email + '?')) return;
      await this.auth.request(path, body);
      this.editGrant();
      this.password = this.repeat = this.grant = '';
      await this.refresh();
      if (this.admin) await this.loadSettings();
      this.notify('Đã lưu thay đổi.');
    });
  }
  setCheckinGate(open: boolean) {
    const action = open ? 'Mở' : 'Đóng';
    if (!confirm(action + ' cổng điểm danh trên tất cả thiết bị?')) return;
    this.run(async () => {
      const result = await this.auth.request('checkin-gate', { open });
      this.config.checkinOpen = result.open;
      if (!result.open) {
        this.resetScan();
        await this.stop();
        this.scanResult = null;
        this.code = '';
      }
      await this.refresh();
    });
  }
  dismissScan() {
    clearTimeout(this.popupTimer);
    this.scanPopup = null;
    this.cd.markForCheck();
  }
  private resetScan() {
    this.replacement = null;
    this.scanVersion++;
    this.dismissScan();
    this.scanResult = null;
    this.scanError = '';
    this.lastRead = undefined;
    this.scanning = false;
  }
  resolveReplacement(confirm: boolean) {
    const pending = this.replacement;
    if (!pending || (confirm && !this.replacementId)) return;
    this.replacement = null;
    if (confirm) this.scan(pending.code, pending.manual, this.replacementId);
  }
  async scan(code: string, manual = false, replaces?: string) {
    code = code.trim();
    if (this.replacement || !code || this.busy || !this.config.checkinOpen) return;
    // A stationary card is decoded repeatedly. Allow the next distinct card immediately.
    if (!replaces && !manual && this.lastRead?.code === code) {
      const now = Date.now();
      const stillVisible = now - this.lastRead.at < 1500;
      this.lastRead.at = now;
      if (stillVisible) return;
    }
    if (this.scanning) return;
    if (!manual) this.lastRead = { code, at: Date.now() };
    const version = ++this.scanVersion;
    clearTimeout(this.popupTimer);
    this.scanPopup = 'pending';
    this.scanError = '';
    this.scanning = true;
    this.scanResult = null;
    this.notify('');
    try {
      const result = await this.auth.request('checkin', { code, manual, replaces });
      if (version !== this.scanVersion) return;
      if (result.choices) {
        this.scanning = false;
        this.dismissScan();
        this.replacementId = '';
        this.replacement = { ...result, code, manual };
        return;
      }
      this.scanResult = result;
      this.scanPopup = result.duplicate ? 'duplicate' : 'success';
      this.code = '';
    } catch (e: any) {
      if (version !== this.scanVersion) return;
      this.scanError = e.message || 'Vui lòng kiểm tra lại mã và kết nối.';
      this.scanPopup = 'error';
    }
    this.scanning = false;
    this.popupTimer = setTimeout(() => this.dismissScan(), this.scanError ? 5500 : 3200);
    this.cd.markForCheck();
    await this.refresh();
  }
  start() {
    if (!this.config.checkinOpen) return;
    this.run(async () => {
      this.camera = true;
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (!this.camera) return;
        this.scanner = new Html5Qrcode('reader');
        await this.scanner.start(
          { facingMode: 'environment' },
          { fps: 10 },
          (code) => {
            if (this.camera) this.scan(code);
          },
          () => {},
        );
        if (!this.camera) this.stop();
      } catch {
        this.camera = false;
        throw Error('Không mở được camera. Kiểm tra quyền camera hoặc nhập MSSV.');
      }
    });
  }
  async stop() {
    this.camera = false;
    this.lastRead = undefined;
    const reader = this.scanner;
    if (reader?.isScanning) await reader.stop().catch(() => {});
  }
}
