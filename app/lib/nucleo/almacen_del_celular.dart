import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// El almacén cifrado para lo que nunca debe salir de este teléfono: el cuaderno de ventas sin internet y lo que se
/// recuerda para vender sin señal. En iOS no viaja en los respaldos ni a otro iPhone (`…ThisDeviceOnly`); en Android
/// la app no hace respaldo automático (`allowBackup="false"` en el manifiesto). Así un cuaderno nunca queda copiado
/// en dos celulares con la misma serie, ni restaurado sin su clave del Keystore.
const almacenDelCelular = FlutterSecureStorage(
  iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
);
