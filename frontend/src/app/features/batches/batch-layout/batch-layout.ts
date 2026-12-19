import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import {
  ActivatedRoute,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { BatchService } from '../../../core/services/batch.service';
import { BrandMark } from '../../../shared/components/brand-mark/brand-mark';

@Component({
  selector: 'app-batch-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, BrandMark],
  templateUrl: './batch-layout.html',
})
export class BatchLayout implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly batchService = inject(BatchService);
  private readonly authService = inject(AuthService);

  readonly batchId = signal<number>(0);
  readonly batchName = signal<string>('');
  readonly isExporting = signal<boolean>(false);
  readonly actionNotice = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);

  ngOnInit(): void {
    const idParam = this.route.snapshot.paramMap.get('batchId') ?? '';
    const numericId = Number(idParam);
    if (Number.isInteger(numericId) && numericId > 0) {
      this.batchId.set(numericId);
      this.batchService.getBatchById(numericId).subscribe({
        next: (batch) => {
          this.batchName.set(batch.name);
        },
        error: () => {
          this.batchName.set(`Lote #${numericId}`);
        },
      });
    }
  }

  onExportExcel(): void {
    const id = this.batchId();
    if (!id || this.isExporting()) {
      return;
    }

    this.isExporting.set(true);
    this.actionError.set(null);
    this.actionNotice.set(null);

    this.batchService
      .exportBatchExcel(id)
      .pipe(finalize(() => this.isExporting.set(false)))
      .subscribe({
        next: (response) => {
          const blob = response.body;
          if (!blob) {
            this.showError('El servidor no devolvió contenido para el archivo Excel.');
            return;
          }

          const contentDisposition = response.headers.get('Content-Disposition');
          const fileName =
            this.extractFileName(contentDisposition) ?? `lote_${id}_export.xlsx`;

          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = fileName;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);

          this.showNotice(`Archivo descargado: ${fileName}`);
        },
        error: (err: unknown) => {
          if (err instanceof HttpErrorResponse && err.status === 0) {
            this.showError('No se pudo conectar con el servidor para exportar.');
            return;
          }
          this.showError('Ocurrió un error al generar el archivo Excel.');
        },
      });
  }

  logout(): void {
    this.authService.logout(true);
  }

  private extractFileName(disposition: string | null): string | null {
    if (!disposition) {
      return null;
    }
    const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";\n]+)"?/i);
    return match ? decodeURIComponent(match[1].trim()) : null;
  }

  private showNotice(message: string): void {
    this.actionNotice.set(message);
    setTimeout(() => this.actionNotice.set(null), 3500);
  }

  private showError(message: string): void {
    this.actionError.set(message);
    setTimeout(() => this.actionError.set(null), 4500);
  }
}
