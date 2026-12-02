import { type PedidoDeNota, textoCanonicoDeNota } from '../../dominio/index.js';

/** SHA-256 en hexadecimal del texto canónico del pedido de nota. Web Crypto estándar, sin módulos de Node. */
export async function huellaDeLaNota(pedido: PedidoDeNota): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(textoCanonicoDeNota(pedido)));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
