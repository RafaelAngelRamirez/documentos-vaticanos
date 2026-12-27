# Licencias y síntesis BYOK

La Capa 2 envía pasajes del corpus local al proveedor que el usuario elige con su propia clave. El proyecto no paga esa llamada.

## Biblia Pueblo de Dios

El pack `bible-pueblo-de-dios-es` es la edición Pueblo de Dios publicada en el archivo de vatican.va (`https://www.vatican.va/archive/ESL0506/__P1.HTM`). Ese texto tiene copyright.

Política por defecto:

- La recuperación y la apertura del versículo siguen offline.
- Esos versículos **no** se envían al proveedor.
- Si el usuario activa el envío, la pantalla muestra la advertencia de copyright antes de la llamada.

Las notas legales de vatican.va piden autorización escrita para reproducción fuera del uso personal. Esta app no tiene esa autorización para reenviar el texto a un tercero. Por eso la exclusión es el valor por defecto.

## Magisterio y patrística

Los pasajes que no son esa Biblia pueden enviarse solo con id `[docId#unidad]`, temperatura 0 y sin web. El verificador local descarta cualquier afirmación cuya cita no sea subcadena exacta del pasaje enviado.

## Clave

La clave BYOK de síntesis se guarda en el almacén seguro del dispositivo (Android Keystore / EncryptedSharedPreferences). En la vista web queda en IndexedDB de este origen. No entra en logs, backup ni en el repositorio.
