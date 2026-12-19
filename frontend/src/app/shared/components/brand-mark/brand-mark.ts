import { Component, input } from '@angular/core';

@Component({
  selector: 'app-brand-mark',
  template: `
    <div class="flex items-center gap-gutter-sm">
      <span class="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
        account_balance
      </span>
      <span class="font-headline text-headline-md text-on-surface whitespace-nowrap">
        {{ title() }}
      </span>
    </div>
  `,
})
export class BrandMark {
  readonly title = input<string>('Portal Financiero');
}
