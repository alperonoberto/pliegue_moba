# Plan de desarrollo

## El juego

- 3v3, dos calles y jungla central, partidas de 12 a 15 minutos.
- Los bots cubren los huecos. Se entra por enlace, sin registro.
- Rendimiento antes que estética.

| MOBA clásico | Pliegue |
|---|---|
| Nexo | Gran Sello de lacre |
| Torres | Tinteros que disparan gotas |
| Súbditos | Pajaritas (cuerpo a cuerpo), cerbatanas (a distancia) y cañones de cartulina (asedio) |
| Jungla | Ranas y zorros plegados |
| Río | Corriente de aire que empuja y cambia de sentido cada cierto tiempo |
| Jefe neutral | Dragón plegado, que aparece en un punto variable y da una mejora al equipo que lo derrota |
| Niebla de guerra | Zonas a lápiz, sin color; donde el equipo tiene visión, el mapa se colorea |
| Objetos | Material de papelería: clips, celo, gomas, plumillas |

### Campeones

- **Trazo** (pincel caligráfico): mago que dibuja líneas de tinta que dañan y ralentizan.
- **Grapa** (grapadora): luchador que clava a los enemigos al suelo.
- **Kabuto** (samurái de cartón): tanque que se despliega como escudo para su equipo.
- **Filo** (tijeras): asesino que atraviesa enemigos y remata a los heridos.
- **Grulla** (origami): apoyo con curas, escudos y un vuelo corto.
- **Dardo** (avión de papel): tirador de largo alcance que gana daño con la distancia.

## Objetivos de rendimiento

| Medida | Objetivo |
|---|---|
| Fluidez en un portátil con gráfica integrada | 60 FPS |
| Bajada por jugador | Menos de 25 KB/s |
| Duración de un tick | Menos de 5 ms |
| Descarga inicial | Menos de 1 MB |

## Fases

- [x] **0. Base y red:** dos navegadores en la misma sala, probados con 100 ms de latencia simulada.
- [x] **1. Combate:** una calle, dos campeones (Dardo y Grapa), súbditos, torres, niebla y victoria.
- [ ] **2. Jugar con amigos:** bots (hecho) y despliegue (imagen lista; falta elegir alojamiento).
- [ ] **3. Juego completo:** mapa 3v3, jungla, corriente, dragón, seis campeones, niveles y unos 12 objetos.
- [ ] **4. Pulido:** sonido, efectos, señales de equipo, opciones gráficas y equilibrio.

Equilibrio pendiente: entre bots, Dardo gana a Grapa unas 3 de cada 4 partidas, y más en 2 contra 2, con bajas parecidas o a favor de Grapa. Matar aún no da ventaja, así que se revisará con `pnpm equilibrio` cuando haya oro y niveles, en la fase 3.

Fuera de la primera versión: cuentas, clasificatorias, móvil, aspectos y 5v5.
