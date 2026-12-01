'use client';
import { useAuth } from '@/lib/auth';
import Crud from '@/components/Crud';

export default function Fletes() {
  const { perfil } = useAuth();
  return (
    <div>
      <h1>Fletes adicionales</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        El flete de cada guía de fruta se registra en la misma guía (valor y viajes). Aquí van los demás: traslado de bins, totes o escaleras,
        grúa, o un viaje compartido entre varias guías. Todos se suman en el reporte de fletes por transportista.
      </p>
      <Crud tabla="gd_fletes" titulo="Fletes adicionales" orden="fecha" puedeEditar={['admin', 'administrativo'].includes(perfil?.rol ?? '')}
        campos={[
          { k: 'fecha', t: 'Fecha', tipo: 'date', req: true, ancho: 150 },
          { k: 'transportista', t: 'Transportista', req: true, ancho: 170 },
          { k: 'origen', t: 'Origen', ancho: 150 },
          { k: 'destino', t: 'Destino', ancho: 150 },
          { k: 'guia', t: 'N° guía', ancho: 130 },
          { k: 'descripcion', t: 'Detalle' },
          { k: 'valor', t: 'Valor $', tipo: 'number', req: true, ancho: 120 },
        ]} />
    </div>
  );
}
