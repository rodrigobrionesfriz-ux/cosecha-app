'use client';
import { useAuth } from '@/lib/auth';
import Crud from '@/components/Crud';
import { MATERIALES } from '@/lib/guias/datos';

export default function Materiales() {
  const { perfil } = useAuth();
  const op = (l: string[]) => l.map((x) => ({ v: x, t: x }));
  return (
    <div>
      <h1>Materiales</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Registra aquí las <b>entradas</b> de materiales (bins, totes, esponjas que llegan del packing con su guía) y cualquier salida que no sea
        una guía de fruta, como devoluciones de bins o escaleras. Las salidas de cada guía de despacho se suman solas en el reporte.
      </p>
      <Crud tabla="gd_materiales" titulo="Movimientos" orden="fecha" puedeEditar={['admin', 'administrativo'].includes(perfil?.rol ?? '')}
        campos={[
          { k: 'fecha', t: 'Fecha', tipo: 'date', req: true, ancho: 150 },
          { k: 'tipo', t: 'Movimiento', tipo: 'select', opciones: [{ v: 'ENTRADA', t: 'Entrada' }, { v: 'SALIDA', t: 'Salida' }], req: true, ancho: 130, def: 'ENTRADA' },
          { k: 'material', t: 'Material', tipo: 'select', opciones: op(MATERIALES), req: true, ancho: 170 },
          { k: 'cantidad', t: 'Cantidad', tipo: 'number', req: true, ancho: 110 },
          { k: 'origen', t: 'Origen', ancho: 180 },
          { k: 'guia', t: 'N° guía', ancho: 120 },
          { k: 'um', t: 'Unidad', ancho: 90, def: 'UNID' },
          { k: 'observacion', t: 'Observación' },
        ]} />
    </div>
  );
}
