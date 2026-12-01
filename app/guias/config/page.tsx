'use client';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import Crud from '@/components/Crud';

export default function Config() {
  const { perfil } = useAuth();
  const [tab, setTab] = useState<'Choferes' | 'Destinos'>('Choferes');
  const puede = ['admin', 'administrativo'].includes(perfil?.rol ?? '');
  return (
    <div>
      <h1>Choferes y destinos</h1>
      <div className="tabs">{(['Choferes', 'Destinos'] as const).map((t) => <button key={t} className={tab === t ? 'activo' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === 'Choferes' && (
        <Crud key="c" tabla="gd_choferes" titulo="Choferes y camiones" orden="chofer" puedeEditar={puede}
          ayuda="Al escribir o leer el RUT del chofer en una guía, se completan solos el nombre, el transportista y la patente. Los choferes nuevos de una guía se agregan aquí automáticamente."
          campos={[
            { k: 'rut', t: 'RUT', req: true, ancho: 140 },
            { k: 'chofer', t: 'Chofer', req: true },
            { k: 'transportista', t: 'Transportista', ancho: 200 },
            { k: 'patente', t: 'Patente habitual', ancho: 140 },
          ]} />
      )}
      {tab === 'Destinos' && (
        <Crud key="d" tabla="gd_destinos" titulo="Destinos (packing)" puedeEditar={puede}
          ayuda="Alias: cómo aparece el destino en la guía (razón social del cliente o planta), separados por coma. Sirven para reconocer el destino al leer la foto. El valor del flete se propone al elegir el destino en una guía."
          campos={[
            { k: 'nombre', t: 'Nombre', req: true, ancho: 200 },
            { k: 'alias', t: 'Alias en la guía', tipo: 'lista' },
            { k: 'valor_flete', t: 'Flete por viaje $', tipo: 'number', ancho: 150 },
          ]} />
      )}
    </div>
  );
}
