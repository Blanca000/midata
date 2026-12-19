import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { BrandMark } from '../../../shared/components/brand-mark/brand-mark';

@Component({
  selector: 'app-login',
  imports: [FormsModule, BrandMark],
  templateUrl: './login.html',
})
export class Login {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly username = signal('');
  readonly password = signal('');
  readonly showPassword = signal(false);
  readonly isSubmitting = signal(false);
  readonly errorMessage = signal<string | null>(null);

  togglePasswordVisibility(): void {
    this.showPassword.update((current) => !current);
  }

  onSubmit(): void {
    const trimmedUser = this.username().trim();
    const currentPassword = this.password();

    if (!trimmedUser || !currentPassword) {
      this.errorMessage.set(
        'Complete su nombre de usuario y contraseña para continuar.'
      );
      return;
    }

    this.errorMessage.set(null);
    this.isSubmitting.set(true);

    this.authService
      .login({ username: trimmedUser, password: currentPassword })
      .pipe(finalize(() => this.isSubmitting.set(false)))
      .subscribe({
        next: () => {
          void this.router.navigate(['/batches']);
        },
        error: (err: unknown) => {
          if (err instanceof HttpErrorResponse) {
            if (err.status === 401) {
              this.errorMessage.set(
                err.error?.message || 'Usuario o contraseña incorrectos.'
              );
              return;
            }
            if (err.status === 0) {
              this.errorMessage.set(
                'No se pudo conectar con el servidor. Verifica que el backend esté en ejecución.'
              );
              return;
            }
            this.errorMessage.set(
              err.error?.message || 'Ocurrió un error al iniciar sesión.'
            );
            return;
          }
          this.errorMessage.set('Ocurrió un error inesperado al iniciar sesión.');
        },
      });
  }
}
