'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';

const MENU = [
  { href: '/guias/', t: 'Guías de despacho', i: '🚚' },
  { href: '/guias/reportes/', t: 'Reportes', i: '📊' },
  { href: '/guias/materiales/', t: 'Materiales', i: '📦' },
  { href: '/guias/fletes/', t: 'Fletes adicionales', i: '💲' },
  { href: '/guias/config/', t: 'Choferes y destinos', i: '⚙️' },
  { href: '/guias/importar/', t: 'Importar Excel', i: '📥' },
];

/** Marco de la app de guías: acceso solo para administradores y administrativos */
export default function ShellGuias({ children }: { children: React.ReactNode }) {
  const { session, perfil, cargando, salir } = useAuth();
  const [ruta, setRuta] = useState('');
  const [abierto, setAbierto] = useState(false);
  useEffect(() => { setRuta(location.pathname); }, []);
  useEffect(() => {
    if (!cargando && (!session || !perfil)) location.replace('/?ir=guias');
  }, [cargando, session, perfil]);

  if (cargando || !perfil) return <div style={{ padding: '2rem' }} className="muted">Cargando…</div>;
  if (!['admin', 'administrativo'].includes(perfil.rol)) {
    return (
      <div className="login">
        <img className="logo-img" src="/logo.svg" alt="QSecha" />
        <h1>QSecha Guías</h1>
        <p className="muted">Tu usuario no tiene acceso a la app de guías. Pide a un administrador que te asigne el rol de administrador o administrativo.</p>
        <button onClick={salir}>Cerrar sesión</button>
      </div>
    );
  }
  const activo = (h: string) => (h === '/guias/' ? ruta === '/guias/' || ruta === '/guias' : ruta.startsWith(h));
  const actual = MENU.find((m) => activo(m.href));
  return (
    <div className="admin">
      <header className="admin-movil no-print">
        <span className="marca"><img src="/logo.svg" alt="" className="marca-ico" />{actual?.t ?? 'Guías'}</span>
        <button className="btn-menu" onClick={() => setAbierto(!abierto)} aria-label="Menú">{abierto ? '✕' : '☰'}</button>
      </header>
      <nav className={`no-print ${abierto ? 'abierto' : ''}`}>
        <div className="marca solo-escritorio"><img src="/logo.svg" alt="" className="marca-ico" />QSecha Guías</div>
        <div className="empresa">{perfil.empresa?.nombre}</div>
        {MENU.map((m) => (
          <a key={m.href} href={m.href} className={activo(m.href) ? 'activo' : ''}><span className="ico">{m.i}</span>{m.t}</a>
        ))}
        <div className="pie">
          {perfil.nombre} <span style={{ opacity: .7 }}>· {perfil.rol}</span><br />
          <button className="chico" onClick={salir}>Cerrar sesión</button>
        </div>
      </nav>
      {abierto && <div className="velo no-print" onClick={() => setAbierto(false)} />}
      <main>{children}</main>
    </div>
  );
}
