import { Dinero } from '../../../../src/compartido/dominio/index.js';
import {
  cargosDeDebito,
  lineasDeCredito,
  NotaDeAjuste,
  NumeroDeFactura,
  type PedidoDeNota,
  textoCanonicoDeNota,
} from '../../../../src/modulos/facturacion/dominio/index.js';
import { emisorDePrueba } from '../datos-de-prueba.js';
import { acreditado, codigo, notaCredito, pedido, referenciaDePrueba, USUARIO, VENTA_ID, ventaDePrueba } from './datos-de-notas.js';

const vendidas = ventaDePrueba().datos.lineas;
const sinNotas = new Map();
const credito = (p: PedidoDeNota) => p as Extract<PedidoDeNota, { tipo: 'credito' }>;

describe('Pedido de nota (HU-06.03)', () => {
  it('lee una devolución, ordena sus líneas y rechaza lo repetido', () => {
    const p = pedido({ lineas: [{ orden: 2, cantidad: '1' }, { orden: 1, cantidad: '2' }] });
    expect('devoluciones' in p && p.devoluciones.map((l) => l.orden)).toEqual([1, 2]);
    expect(codigo(() => pedido({ lineas: [{ orden: 1, cantidad: '1' }, { orden: 1, cantidad: '2' }] }))).toBe('nota.linea-repetida');
    expect(codigo(() => pedido({ lineas: [] }))).toBe('nota.lineas-invalidas');
    expect(codigo(() => pedido({ lineas: [{ orden: 0, cantidad: '1' }] }))).toBe('nota.linea-invalida');
    expect(codigo(() => pedido({ lineas: [{ orden: 1, cantidad: 1 }] }))).toBe('nota.linea-invalida');
  });

  it('la anulación no lleva líneas y el concepto debe ser del tipo de nota', () => {
    expect(pedido({ concepto: 'anulacion', lineas: [] }).concepto).toBe('anulacion');
    expect(codigo(() => pedido({ concepto: 'anulacion' }))).toBe('nota.lineas-invalidas');
    expect(codigo(() => pedido({ concepto: 'intereses' }))).toBe('nota.concepto-invalido');
    expect(codigo(() => pedido({ tipo: 'debito', concepto: 'devolucion' }))).toBe('nota.concepto-invalido');
    expect(codigo(() => pedido({ tipo: 'otro' }))).toBe('nota.tipo-invalido');
  });

  it('exige un motivo limpio de 5 a 200 letras', () => {
    expect(pedido({ motivo: '  Se‮ devolvió\u0007 todo  ' }).motivo).toBe('Se devolvió todo');
    expect(codigo(() => pedido({ motivo: 'no' }))).toBe('nota.motivo-invalido');
    expect(codigo(() => pedido({ motivo: 'x'.repeat(201) }))).toBe('nota.motivo-invalido');
    expect(codigo(() => pedido({ motivo: 5 }))).toBe('nota.motivo-invalido');
    // Por letras, como la base: 5 emojis bastan y 201 sobran (hallazgo B2).
    expect(pedido({ motivo: '😀😀😀😀😀' }).motivo).toBe('😀😀😀😀😀');
    expect(codigo(() => pedido({ motivo: '😀😀😀😀' }))).toBe('nota.motivo-invalido');
    expect(codigo(() => pedido({ motivo: '😀'.repeat(201) }))).toBe('nota.motivo-invalido');
  });

  it('la huella cambia con cualquier dato del pedido', () => {
    const a = textoCanonicoDeNota(pedido());
    expect(textoCanonicoDeNota(pedido())).toBe(a);
    expect(textoCanonicoDeNota(pedido({ lineas: [{ orden: 1, cantidad: '2' }] }))).not.toBe(a);
    expect(textoCanonicoDeNota(pedido({ motivo: 'Otro motivo distinto' }))).not.toBe(a);
  });
});

describe('Líneas de la nota crédito: nunca más que el saldo de la factura', () => {
  it('la anulación acredita la factura entera, al centavo', () => {
    const lineas = lineasDeCredito(vendidas, credito(pedido({ concepto: 'anulacion', lineas: [] })), sinNotas);
    expect(lineas.map((l) => l.desglose.total.aTexto())).toEqual(['7500.00', '6400.00']);
    expect(lineas.map((l) => l.cantidadDevuelta.aTexto())).toEqual(['3', '2']);
  });

  it('no anula una factura que ya tiene notas crédito', () => {
    const previas = new Map([[1, acreditado('1', '2100.84', '399.16')]]);
    expect(codigo(() => lineasDeCredito(vendidas, credito(pedido({ concepto: 'anulacion', lineas: [] })), previas))).toBe(
      'nota.factura-con-notas',
    );
  });

  it('devolver una parte separa la base y el IVA con la regla del catálogo', () => {
    const [linea] = lineasDeCredito(vendidas, credito(pedido()), sinNotas);
    expect(linea!.desglose.base.aTexto()).toBe('2100.84');
    expect(linea!.desglose.iva.aTexto()).toBe('399.16');
    expect(linea!.ordenDeVenta).toBe(1);
  });

  it('devolver lo último que queda acredita exactamente el saldo: las partes suman la línea vendida', () => {
    // Vendidas 3 gaseosas: base 6302.52 e IVA 1197.48. Ya se devolvieron 2 (4201.68 + 798.32).
    const previas = new Map([[1, acreditado('2', '4201.68', '798.32')]]);
    const [linea] = lineasDeCredito(vendidas, credito(pedido()), previas);
    expect(linea!.desglose.base.aTexto()).toBe('2100.84');
    expect(linea!.desglose.iva.aTexto()).toBe('399.16');
    const raro = new Map([[1, acreditado('2', '4201.69', '798.31')]]);
    expect(lineasDeCredito(vendidas, credito(pedido()), raro)[0]!.desglose.base.aTexto()).toBe('2100.83');
  });

  it('rechaza devolver más de lo que queda, una línea que no existe o cantidades sin valor', () => {
    expect(codigo(() => lineasDeCredito(vendidas, credito(pedido({ lineas: [{ orden: 1, cantidad: '4' }] })), sinNotas))).toBe('nota.cantidad-excede');
    const previas = new Map([[1, acreditado('3', '6302.52', '1197.48')]]);
    expect(codigo(() => lineasDeCredito(vendidas, credito(pedido()), previas))).toBe('nota.cantidad-excede');
    expect(codigo(() => lineasDeCredito(vendidas, credito(pedido({ lineas: [{ orden: 3, cantidad: '1' }] })), sinNotas))).toBe('nota.linea-no-encontrada');
    expect(codigo(() => lineasDeCredito(vendidas, credito(pedido({ lineas: [{ orden: 1, cantidad: '0.000001' }] })), sinNotas))).toBe('nota.cantidad-invalida');
    expect(codigo(() => lineasDeCredito(vendidas, credito(pedido({ lineas: [{ orden: 1, cantidad: '-1' }] })), sinNotas))).toBe('nota.cantidad-invalida');
    expect(codigo(() => lineasDeCredito(vendidas, credito(pedido({ lineas: [{ orden: 1, cantidad: '1e2' }] })), sinNotas))).toBe('nota.cantidad-invalida');
  });

  it('tras una rebaja, devolver todo acredita solo lo que quedó; una parte que ya no cabe se rechaza', () => {
    const rebajada = new Map([[1, acreditado('0', '5882.35', '1117.65')]]); // se rebajaron $7.000 de $7.500
    const todo = lineasDeCredito(vendidas, credito(pedido({ lineas: [{ orden: 1, cantidad: '3' }] })), rebajada);
    expect(todo[0]!.desglose.total.aTexto()).toBe('500.00');
    expect(codigo(() => lineasDeCredito(vendidas, credito(pedido({ lineas: [{ orden: 1, cantidad: '1' }] })), rebajada))).toBe('nota.valor-excede');
  });

  it('la rebaja no devuelve mercancía y no pasa del saldo en pesos', () => {
    const rebaja = credito(pedido({ concepto: 'rebaja', lineas: [{ orden: 2, valor: '1000' }] }));
    const [linea] = lineasDeCredito(vendidas, rebaja, sinNotas);
    expect(linea!.cantidadDevuelta.esCero()).toBe(true);
    expect(linea!.desglose.iva.esCero()).toBe(true); // el arroz está excluido
    expect(linea!.descripcion).toBe('Rebaja: Arroz 500 g');
    const demas = credito(pedido({ concepto: 'ajuste-de-precio', lineas: [{ orden: 2, valor: '6400.01' }] }));
    expect(codigo(() => lineasDeCredito(vendidas, demas, sinNotas))).toBe('nota.valor-excede');
    const cero = credito(pedido({ concepto: 'rebaja', lineas: [{ orden: 2, valor: '0.00' }] }));
    expect(codigo(() => lineasDeCredito(vendidas, cero, sinNotas))).toBe('nota.valor-invalido');
  });
});

describe('Cargos de la nota débito', () => {
  it('separa el IVA de cada cargo y exige descripción, valor y tratamiento válidos', () => {
    const [interes, gasto] = cargosDeDebito([
      { descripcion: 'Intereses de mora', valor: '11900', tipoDeIva: 'gravado', tarifaIva: '19' },
      { descripcion: 'Envío', valor: '5000', tipoDeIva: 'excluido', tarifaIva: null },
    ]);
    expect(interes!.desglose.base.aTexto()).toBe('10000.00');
    expect(gasto!.desglose.iva.esCero()).toBe(true);
    const cargo = (extra: object) => () => cargosDeDebito([{ descripcion: 'Intereses', valor: '100', tipoDeIva: 'gravado', tarifaIva: '19', ...extra }]);
    expect(codigo(cargo({ valor: '0' }))).toBe('nota.valor-invalido');
    expect(codigo(cargo({ valor: '1000000000.01' }))).toBe('nota.valor-invalido');
    expect(codigo(cargo({ descripcion: '​' }))).toBe('nota.cargo-invalido');
    expect(codigo(cargo({ tipoDeIva: 'otro' }))).toBe('iva.tipo-invalido');
    expect(codigo(cargo({ tarifaIva: '16' }))).toBe('iva.tarifa-invalida');
  });
});

describe('Nota de ajuste', () => {
  const lineas = () => lineasDeCredito(vendidas, credito(pedido()), sinNotas);

  it('suma sus líneas y exige el prefijo de su serie', () => {
    expect(notaCredito(lineas()).total.aTexto()).toBe('2500.00');
    expect(codigo(() => NotaDeAjuste.registrar({ ...notaCredito(lineas()).datos, numero: NumeroDeFactura.de('ND', 1) }))).toBe('nota.prefijo-invalido');
    expect(codigo(() => NotaDeAjuste.registrar({ ...notaCredito(lineas()).datos, concepto: 'intereses' }))).toBe('nota.concepto-invalido');
    expect(codigo(() => NotaDeAjuste.registrar({ ...notaCredito(lineas()).datos, lineas: [] }))).toBe('nota.sin-lineas');
  });

  it('su documento usa el comprador y el medio de pago de la factura y la referencia aceptada', () => {
    const documento = notaCredito(lineas()).aDocumento(emisorDePrueba(), ventaDePrueba(), referenciaDePrueba());
    expect(documento.codigoDelConcepto).toBe('1');
    expect(documento.adquirente.razonSocial).toBe('Cliente de Prueba S.A.S.');
    expect(documento.formaDePago.medio).toBe('10');
    expect(documento.total.esIgualA(Dinero.de('2500'))).toBe(true);
  });

  it('no sale con una referencia posterior a la nota ni para otra venta', () => {
    const nota = notaCredito(lineas());
    expect(codigo(() => nota.aDocumento(emisorDePrueba(), ventaDePrueba(), { ...referenciaDePrueba(), fecha: '2026-11-24' }))).toBe('nota.referencia-invalida');
    expect(codigo(() => nota.aDocumento(emisorDePrueba(), ventaDePrueba(), { ...referenciaDePrueba(), cufe: 'x' }))).toBe('nota.referencia-invalida');
    const otra = NotaDeAjuste.guardada({ ...nota.datos, ventaId: USUARIO });
    expect(codigo(() => otra.aDocumento(emisorDePrueba(), ventaDePrueba(), referenciaDePrueba()))).toBe('nota.venta-distinta');
    expect(nota.datos.ventaId).toBe(VENTA_ID);
  });
});
