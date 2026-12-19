import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login').then((m) => m.Login),
  },
  {
    path: 'batches',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/batches/batch-list/batch-list').then((m) => m.BatchList),
  },
  {
    path: 'batches/new',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/batches/batch-new/batch-new').then((m) => m.BatchNew),
  },
  {
    path: 'batches/:batchId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/batches/batch-layout/batch-layout').then(
        (m) => m.BatchLayout
      ),
    children: [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: 'datos-afiliado',
      },
      {
        path: 'datos-afiliado',
        loadComponent: () =>
          import('./features/batches/pages/datos-afiliado/datos-afiliado').then(
            (m) => m.DatosAfiliado
          ),
      },
      {
        path: 'datos-solicitante',
        loadComponent: () =>
          import(
            './features/batches/pages/datos-solicitante/datos-solicitante'
          ).then((m) => m.DatosSolicitante),
      },
      {
        path: 'detalle-concepto',
        loadComponent: () =>
          import(
            './features/batches/pages/detalle-concepto/detalle-concepto'
          ).then((m) => m.DetalleConcepto),
      },
      {
        path: 'ver-datos',
        loadComponent: () =>
          import('./features/batches/pages/ver-datos/ver-datos').then(
            (m) => m.VerDatos
          ),
      },
    ],
  },
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'batches',
  },
  {
    path: '**',
    redirectTo: 'batches',
  },
];
