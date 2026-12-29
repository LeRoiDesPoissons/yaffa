import { Component, getLocale, setLocale } from '@leroidespoissons/yaffa/core';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent {
  get locale(): string {
    return getLocale();
  }

  switchLocale(next: string) {
    setLocale(next);
  }
}
