import { ErrorDominio } from '../../../../compartido/dominio/index.js';

// Rechazos de una nota que dependen de lo guardado (no de la forma del pedido). Códigos estables para la app.

export const notaConOtroPedido = () =>
  new ErrorDominio('nota.id-en-uso', 'Ese id ya es de otra nota con otro contenido: la app debe usar un id nuevo');

export const notaNoEncontrada = () => new ErrorDominio('nota.no-encontrada', 'No encontramos esa nota');

export const facturaNoAceptada = () =>
  new ErrorDominio('nota.factura-no-aceptada', 'Solo se corrige una factura que la DIAN ya aprobó');

export const soloFacturas = () =>
  new ErrorDominio('nota.solo-facturas', 'Esta venta salió con tiquete POS: por ahora solo se corrigen facturas electrónicas');

export const limiteDeNotasPorFactura = () =>
  new ErrorDominio('nota.limite-por-factura', 'Esta factura llegó al máximo de 50 notas. Escríbenos para corregirla');

export const limiteDiarioDeNotas = () =>
  new ErrorDominio('nota.limite-diario', 'Llegaste al máximo de correcciones del día. Si es un error, escríbenos');

/** Otra petición con el mismo id ganó la carrera: se deshace esta transacción (y su número) y se lee la ganadora. */
export class ChoqueDeNota extends Error {
  constructor() {
    super('Otra petición guardó primero una nota con este id');
    this.name = 'ChoqueDeNota';
  }
}
