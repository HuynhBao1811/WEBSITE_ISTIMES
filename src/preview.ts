import { Component, ViewChild, AfterViewInit } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { Portal } from './app/portal';
import { AuthService } from './app/services/auth.service';

// Standalone design preview. All changes disappear when this page reloads.
class SampleSurvey {
  user = { fullName: 'Nguyễn Văn A', email: 'daibieumau@st.uel.edu.vn', role: 'user' };
  mine = {
    ...this.user, id: 'ĐB-001', mssv: 'K24000001', unit: 'K24411', kind: 'Chính thức',
    checkedIn: false, draft: null, profile: null, submittedAt: '', qr: '',
  };
  async request(path: string, body?: any) {
    if (path === 'state') return {
      user: this.user, rows: [], mine: structuredClone(this.mine),
      config: { title: 'Đại hội đại biểu Đoàn TNCS Hồ Chí Minh Khoa Hệ thống Thông tin',
        date: '2027-01-17', place: '', term: '', locked: false },
    };
    if (path === 'draft') this.mine.draft = structuredClone(body);
    else if (path === 'survey') {
      this.mine.profile = structuredClone(body);
      this.mine.draft = null;
      this.mine.submittedAt = new Date().toISOString();
      this.mine.qr = 'IS-TIMES-PREVIEW-ONLY';
    } else throw Error('Bản xem thử chỉ hỗ trợ khai báo mẫu.');
    return { ok: true };
  }
  logout() { location.reload(); }
}

@Component({
  selector: 'app-root',
  imports: [Portal],
  providers: [{ provide: AuthService, useClass: SampleSurvey }],
  template: `<div class="notice">Xem thử · Chỉ dùng dữ liệu mẫu. Phiếu không gửi đến BTC.
    <button (click)="reset()">Làm lại</button></div><app-portal />`,
  styles: `.notice { background:#144e8c;color:white;text-align:center;padding:8px 10px;font-size:14px }
    button { margin-left:10px;background:white;color:#144e8c;border:0;border-radius:5px;padding:6px 10px;cursor:pointer }
    @media(min-width:901px){.notice{margin-left:250px}}`,
})
class Preview implements AfterViewInit {
  @ViewChild(Portal) portal!: Portal;
  ngAfterViewInit() { this.portal.go(1); }
  reset() { location.reload(); }
}
bootstrapApplication(Preview);
