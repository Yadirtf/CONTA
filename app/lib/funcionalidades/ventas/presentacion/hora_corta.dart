/// «03/12 10:04» en la hora del celular que mira: para leer de un vistazo cuándo se cobró y cuándo llegó.
String horaCorta(DateTime hora) {
  final h = hora.toLocal();
  String dos(int n) => n.toString().padLeft(2, '0');
  return '${dos(h.day)}/${dos(h.month)} ${dos(h.hour)}:${dos(h.minute)}';
}
