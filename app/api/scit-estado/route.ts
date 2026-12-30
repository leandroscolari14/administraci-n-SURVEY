export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

/**
 * Estado del SCIT en solo lectura (libre o quién lo está usando y desde cuándo), para el widget del celular.
 * Es público a propósito: el widget no puede guardar contraseñas. Usar y liberar se hace desde la app.
 */
export async function GET() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || '', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '', { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc('estado_scit_publico');
  const fila = data?.[0];
  if (error || !fila) return NextResponse.json({ error: 'no se pudo leer el estado del SCIT' }, { status: 502 });

  const libre = fila.usuario === 'Libre';
  return NextResponse.json(
    { libre, usuario: libre ? null : fila.usuario, desde: fila.fecha_actualizacion },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
