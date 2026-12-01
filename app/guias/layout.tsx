import type { Metadata } from 'next';
import ShellGuias from '@/components/guias/ShellGuias';

export const metadata: Metadata = {
  title: 'QSecha Guías · Guías de despacho',
  applicationName: 'QSecha Guías',
  description: 'Control de guías de despacho, fletes y materiales',
  manifest: '/guias.webmanifest',
  appleWebApp: { capable: true, title: 'Guías', statusBarStyle: 'default' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ShellGuias>{children}</ShellGuias>;
}
