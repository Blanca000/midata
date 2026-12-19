import { Component } from '@angular/core';
import { CaptureTable } from '../../components/capture-table/capture-table';

@Component({
  selector: 'app-datos-afiliado',
  imports: [CaptureTable],
  template: `<app-capture-table step="afiliado" title="Datos Afiliado" />`,
})
export class DatosAfiliado {}
