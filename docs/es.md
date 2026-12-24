# Hikvision AX PRO

## Presentación

Esta integración conecta Gladys con una central de alarma inalámbrica **Hikvision AX PRO** (y con el
AX Hub) **en su red local**, mediante la interfaz ISAPI de la central, la que usa su página web. Sin
nube ni cuenta Hik-Connect: Gladys habla directamente con la central.

Usted obtiene:

- un dispositivo por **partición** de la central (su modo, la alarma en curso);
- un dispositivo por **zona** (lo que ve su detector, su batería, su señal de radio, su
  antisabotaje…);
- disparadores de escena cuando una partición entra en alarma o cambia de modo, una acción de escena
  para armar o desarmar, y un widget para el panel.

> **Desarrollada sin el hardware: comentarios bienvenidos.** Se escribió a partir del código y de las
> respuestas publicadas de la integración de Home Assistant `hikaxpro_hacs`, y se probó contra una
> central simulada. Indique lo que funciona y lo que no en las
> [incidencias](https://github.com/guim31/gladys-hikvision-ax-pro/issues). Esta integración no está
> afiliada a Hikvision.

La integración `prohand/gladys-hikvision` de la tienda cubre las cámaras y grabadores Hikvision, no la
alarma AX PRO: ambas pueden instalarse a la vez.

## Requisitos

- Una central Hikvision AX PRO (DS-PWA32, DS-PWA64, DS-PWA96…) o un AX Hub, accesible desde Gladys en
  la red local. Asígnele una dirección fija en su router.
- Un **usuario de la central con el rol Administrador**. El rol Instalador, o una cuenta de instalador
  con la misma dirección de e-mail, impide armar (conocido en Home Assistant). A menudo el usuario es
  `admin`, o la dirección de e-mail de la cuenta Hik-Connect que instaló la central.
- Firmware: los usuarios de Home Assistant señalan el firmware 1.2.9 como el más estable.

## Configuración

### Dirección de la central

La dirección IP (o el nombre) de la central, por ejemplo `192.168.1.50`. Puede seguir un puerto
(`192.168.1.50:8080`). HTTP por defecto; escriba `https://…` si su central tiene un certificado
válido.

### Usuario de la central y Contraseña

El usuario y la contraseña con los que Gladys se conecta. **Tras varios rechazos, la central bloquea la
cuenta** (a menudo 30 minutos): al primer rechazo, la integración deja de leer la central hasta un
cambio de configuración, una búsqueda de dispositivos o una pulsación en «Probar la conexión».

### Método de conexión

- **Sesión (página web)**: la conexión de la página web de la central, la que usa Home Assistant. Por
  defecto.
- **HTTP Digest**: la conexión ISAPI estándar. Pruébela si la sesión falla con su firmware.

### Armado desde Gladys

- **Desactivado (solo estados)**: Gladys muestra la alarma sin cambiarla nunca.
- **Solo armar** (por defecto): el widget y la acción de escena pueden armar.
- **Armar y desarmar**: también pueden desarmar. Quien use sus paneles y escenas puede entonces
  desarmar su alarma.

La alarma nunca se maneja como un interruptor, ni con un asistente de voz: todas las funciones son de
solo lectura.

### Lectura de la central

Cada 10 segundos, **cada 30 segundos** (por defecto, como Home Assistant) o cada minuto. Cada lectura
son dos peticiones a la central. La central no envía nada: una alarma o un cambio de modo se ve en la
lectura siguiente. Leer muy a menudo puede volver inestables las centrales pequeñas.

### Idioma de nombres y textos

El idioma de los nombres de las funciones, y de las particiones y zonas sin nombre en la central
(francés por defecto). Gladys conserva los nombres elegidos al añadir un dispositivo.

### Acciones

**Probar la conexión** se conecta a la central y lee sus particiones y zonas. No se arma ni se desarma
nada. Un usuario rechazado o bloqueado se prueba una vez más.

## Los dispositivos

En **Integraciones → Hikvision AX PRO → Descubrir**, añada los dispositivos que desee.

**Una partición** (subsistema de la central, «AX PRO House»):

| Función           | Valores                                                                               |
| ----------------- | ------------------------------------------------------------------------------------- |
| Modo              | Desarmada, Armada total, Armada parcial, Armada vacaciones, Retardo de salida         |
| Alarma en curso   | 1 mientras la partición está en alarma, hasta que se desarma                          |
| Central accesible | 0 mientras la central no responde (los demás valores son entonces los últimos leídos) |

**Una zona** (un detector), según su tipo y lo que indica:

| Función                                                                 | Valores                                                               |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Apertura, Movimiento, Humo, Fuga de agua, Monóxido de carbono, Activado | Lo que ve el detector (un detector de apertura: 0 abierto, 1 cerrado) |
| Alarma en curso                                                         | 1 mientras la zona está en alarma                                     |
| Sabotaje                                                                | 1 cuando el antisabotaje está abierto                                 |
| Batería, Batería baja                                                   | Nivel en % y batería baja (detectores inalámbricos)                   |
| Señal                                                                   | Señal de radio tal como la da la central (inalámbricos)               |
| Temperatura, Humedad                                                    | Cuando el detector las mide                                           |
| Detector accesible                                                      | 0 cuando la central perdió el detector                                |

## El widget

Añada el widget **Alarma AX PRO** a un panel. Muestra el modo de las particiones (o de la partición
elegida en **Partición (vacío: todas)**), las zonas en detección en este momento, las averías de las
zonas (batería baja, sabotaje, inaccesible), y los botones **Armar total**, **Armar parcial** y
**Desarmar** que permite «Armado desde Gladys». Desarmar pide una confirmación. El modo actual se marca
con una casilla.

Ajustes: **Mostrar las zonas en detección**, **Mostrar las averías**, **Mostrar los botones**.

## Disparadores de escena

- **Alarma AX PRO disparada**: una partición entró en alarma. Filtro: la partición. Variables: la
  partición, las zonas en alarma.
- **AX PRO armada o desarmada**: una partición se estabilizó en otro modo (Desarmada, Armada total,
  Armada parcial, Armada vacaciones), desde un teclado, un mando, Hik-Connect o Gladys. Filtros: la
  partición, el nuevo modo. Variables: el nuevo modo, la partición.

Al arrancar la integración, una alarma ya en curso dispara una vez «Alarma AX PRO disparada» (el contenedor puede reiniciarse durante una intrusión); el modo actual no dispara nada. Un retardo de salida cancelado no es un cambio de modo.

## Acción de escena

**Armar o desarmar la AX PRO**: arma total, arma parcial o desarma una partición, o todas cuando no se
elige ninguna. La salida da el modo leído justo después de la orden (a menudo el retardo de salida).
Si la central rechaza (zona abierta, avería, permisos del usuario), la escena muestra el error.

## Ejemplos de escenas

- Cuando **Alarma AX PRO disparada**: enviar un mensaje con las zonas en alarma, encender las luces.
- Cuando todos han salido de casa: **Armar o desarmar la AX PRO**, Armar total.
- Cuando **AX PRO armada o desarmada** con el modo Desarmada: apagar las luces de alarma.

## Solución de problemas

- **«La central rechazó el usuario o la contraseña»**: compruébelos en la configuración. Gladys se
  detiene al primer rechazo para que la central no bloquee la cuenta.
- **«La central bloqueó la cuenta»**: espere el desbloqueo (a menudo 30 minutos), compruebe la
  contraseña y guarde la configuración.
- **«La central no responde»**: compruebe la dirección y que Gladys llega a la red de la central.
- **«La central responde, pero no como una AX PRO»**: compruebe la dirección, o elija el otro método
  de conexión.
- **La central no se deja armar**: cierre las zonas abiertas, compruebe las baterías y use un usuario
  con el rol Administrador. El diagnóstico de Hik-Connect indica por qué la central no arma.

Para ver lo que hace la integración, ponga el nivel de registro `LOG_LEVEL=debug`.

## Límites

- Solo lectura periódica: una alarma aparece en Gladys en la lectura siguiente (30 segundos por
  defecto).
- Aún sin exclusión de zonas, sin control de sirenas ni relés, sin dispositivos de teclado o
  repetidor.
- El modo vacaciones se muestra, pero no se ofrece como orden.
- La señal de radio es el número que da la central, sin unidad.

## Datos y seguridad

La dirección, el usuario y la contraseña se quedan en la configuración de Gladys. La integración no
guarda nada en `/data`, solo habla con la central, en la red local, y nunca escribe la contraseña ni
la sesión en sus registros. Al detenerse, cierra su sesión en la central.

Créditos: el protocolo y las respuestas publicadas vienen de
[petrleocompel/hikaxpro_hacs](https://github.com/petrleocompel/hikaxpro_hacs) y
[petrleocompel/hikaxpro](https://github.com/petrleocompel/hikaxpro) (MIT).
