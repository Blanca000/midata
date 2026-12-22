import { Component, input } from '@angular/core';

@Component({
  selector: 'app-brand-mark',
  template: `
    <div class="flex items-center gap-gutter-sm">

      <span class="font-headline text-headline-md text-on-surface whitespace-nowrap">
        {{ title() }}
      </span>
    </div>
  `,
})
export class BrandMark {
  readonly title = input<string>('Mitza y Didefi');
}
