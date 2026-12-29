import { Component, inject } from '@angular/core';
import { AuthService } from './services/auth.service';
import { LandingLoginComponent } from './components/landing-login/landing-login';
import { Portal } from './portal';
@Component({
  selector: 'app-root',
  imports: [LandingLoginComponent, Portal],
  template: '@if(auth.token()){<app-portal/>}@else{<app-landing-login/>}',
})
export class App {
  auth = inject(AuthService);
}
