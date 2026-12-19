import { Component } from '@angular/core';
import { CaptureTable } from '../../components/capture-table/capture-table';

@Component({
  selector: 'app-datos-solicitante',
  imports: [CaptureTable],
  template: `<app-capture-table step="solicitante" title="Datos Solicitante" />`,
})
export class DatosSolicitante {}
