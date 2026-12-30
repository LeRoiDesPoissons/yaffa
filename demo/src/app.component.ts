import { Component, Injector, getLocale, setLocale, t } from '@leroidespoissons/yaffa/core';
import { AuthStore, loginUser, logoutUser } from './store/auth.store';
import { LiveUpdatesService } from './services/live-updates.service';
import { APP_CONFIG } from './shared/tokens';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent {
  readonly config = Injector.resolve(APP_CONFIG);
  readonly user = this.authStore.select('user');
  readonly wsStatus = this.live.status;

  showAuthModal = false;
  loginName = 'Ada Lovelace';
  loginRole: 'admin' | 'member' = 'admin';

  constructor(
    private authStore: AuthStore,
    private live: LiveUpdatesService
  ) {}

  get locale(): string {
    return getLocale();
  }

  tr(key: string): string {
    return t(key);
  }

  toggleLocale() {
    setLocale(getLocale() === 'en' ? 'fr' : 'en');
  }

  openLogin() {
    this.showAuthModal = true;
  }

  submitLogin(e: Event) {
    e.preventDefault();
    const name = this.loginName.trim() || 'Ada Lovelace';
    this.authStore.dispatch(
      loginUser({
        name,
        role: this.loginRole,
        token: `jwt-${Date.now()}`
      })
    );
    this.showAuthModal = false;
  }

  signOut() {
    this.authStore.dispatch(logoutUser());
  }
}
