import { Component } from '@angular/core';
import { CaptureTable } from '../../components/capture-table/capture-table';

@Component({
  selector: 'app-detalle-concepto',
  imports: [CaptureTable],
  template: `<app-capture-table step="concepto" title="Detalle Concepto" />`,
})
export class DetalleConcepto {}
