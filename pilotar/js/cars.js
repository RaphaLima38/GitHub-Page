// Carros do jogo: física, som, modelo 3D, pinturas e ficha técnica.
import { SPEC, SPEC_TYPER, SPEC_C63, SPEC_GTR, SPEC_DEMON, SPEC_812 } from './physics.js?v=5.3';

export const CARS = [
  {
    id: 'gt3rs', name: 'Porsche 911 GT3 RS', brand: 'Porsche', short: 'GT3 RS', year: 2023, tag: 'Rei das curvas',
    model: 'assets/gt3rs.glb', sound: 'gt3rs', spec: SPEC, whine: 1,
    sheet: [['Motor', '4.0 boxer 6, aspirado'], ['Potência', '525 cv a 8.500 rpm'], ['Torque', '465 N·m a 6.300 rpm'], ['0–100 km/h', '3,2 s · máxima 296 km/h'], ['Corte de giro', '9.000 rpm'], ['Tração', 'traseira'], ['Câmbio', 'PDK, trocas em 50 ms'], ['Peso', '1.430 kg']],
    bars: { Potência: 0.95, Aderência: 0.8, Drift: 0.95, Estabilidade: 0.55 },
    look: {
      paint: /carPaint/, glass: n => /glass/i.test(n) && !/blackGlass/.test(n), brake: /brakelight|taillight_running/, head: /headlight_high|led_lights/,
      wheel: o => /chrome_wheels_20x9/.test(o.name) && o.children.length, tire: o => /^Object_4\.?00\d$/.test(o.name), fixed: o => /brakedisc/.test(o.name) && o.children.length,
      exhaust: [0, 0.5, 1.25], lights: 0.95, hl: { type: 'led', col: 0xf4f6ff },
    },
    paints: [['Prata GT', null, '#b9bcc0'], ['Vermelho Guards', 0xa3121b], ['Azul Shark', 0x1f5fa8], ['Verde Python', 0x3f8a33], ['Amarelo Racing', 0xe8b800], ['Preto', 0x101113]],
    credit: 'Modelo 3D "Porsche GT3 RS" de Black Snow (CC BY 4.0), simplificado para a web.',
  },
  {
    id: 'typer', name: 'Honda Civic Type R', brand: 'Honda', short: 'Type R', year: 2023, tag: 'Feito para a pista',
    model: 'assets/civic-type-r.glb', sound: 'typer', spec: SPEC_TYPER, whine: 0,
    sheet: [['Motor', 'K20C1 2.0 turbo, 4 cilindros'], ['Potência', '329 cv a 6.500 rpm'], ['Torque', '420 N·m de 2.600 a 4.000 rpm'], ['Turbo', 'até 25 psi (1,7 bar)'], ['0–100 km/h', '5,4 s · máxima 275 km/h'], ['Corte de giro', '7.000 rpm'], ['Tração', 'dianteira'], ['Câmbio', 'manual de 6 marchas'], ['Peso', '1.430 kg']],
    bars: { Potência: 0.7, Aderência: 0.9, Drift: 0.35, Estabilidade: 0.9 },
    look: {
      paint: /Paint_Material/, glass: n => /Window_Material/.test(n), brake: /RED_GLASS/, head: /LightA_Material/, headSoft: true, glassOpacity: 0.95,
      wheel: o => /^wheel_[FR][LR]$/.test(o.name), tire: null, fixed: o => /^caliper_[FR][LR]$/.test(o.name),
      exhaust: [0, 0.38, 1.05], lights: 0.95, hl: { type: 'led', col: 0xf6f7ff, I: 64 }, scale: 100,   // modelo em centímetros
    },
    paints: [['Branco Championship', null, '#ecebe6'], ['Vermelho Rallye', 0xb5121b], ['Azul Boost', 0x1d3f8f], ['Cinza Sonic', 0x80868e], ['Preto Cristal', 0x0f1012]],
    credit: 'Modelo 3D "2023 Honda Civic Type R" de Ddiaz Design (CC BY-NC-SA 4.0), simplificado para a web e distribuído sob a mesma licença.',
  },
  {
    id: 'c63', name: 'Mercedes-Benz C63 AMG', brand: 'Mercedes-AMG', short: 'C63 AMG', year: 2008, tag: 'V8 6.2 aspirado',
    model: 'assets/c63-amg.glb', sound: 'c63', spec: SPEC_C63, whine: 0,
    sheet: [['Motor', 'M156 6.2 V8, aspirado'], ['Potência', '457 cv a 6.800 rpm'], ['Torque', '600 N·m a 5.000 rpm'], ['0–100 km/h', '4,5 s · máxima 250 km/h (limitada)'], ['Corte de giro', '7.200 rpm'], ['Tração', 'traseira'], ['Câmbio', 'AMG SPEEDSHIFT de 7 marchas'], ['Peso', '1.730 kg']],
    bars: { Potência: 0.85, Aderência: 0.7, Drift: 0.9, Estabilidade: 0.6 },
    look: {
      paint: /^c63color$/, glass: n => n === 'vidrio', brake: /^c63luz_tras$/, brakeSoft: true, head: /^c63luz$/, headSoft: true, covers: /^c63luz2/,
      wheel: o => /^wheel_[FR][LR]$/.test(o.name), tire: null, fixed: o => /^caliper_[FR][LR]$/.test(o.name),
      exhaust: [[0.53, 0.28, 0.72], [-0.53, 0.28, 0.72]], lights: 0.55, hl: { type: 'halogen', col: 0xffd49a }, scale: 100,   // 4 saídas, duas de cada lado
    },
    paints: [['Prata Iridium', null, '#a7aaad'], ['Preto Obsidiana', 0x0e0f11], ['Branco Calcita', 0xe9e9e6], ['Vermelho Fogo', 0x9e0f16], ['Azul Tanzanita', 0x1b2c5a], ['Cinza Palladium', 0x5d6166]],
    credit: 'Modelo 3D "2008 Mercedes-Benz C63 AMG" de Ddiaz Design (CC BY-NC-SA 4.0), simplificado para a web e distribuído sob a mesma licença.',
  },
  {
    id: 'gtr', name: 'Nissan GT-R', brand: 'Nissan', short: 'GT-R', year: 2017, tag: 'Godzilla, tração integral',
    model: 'assets/gtr-r35.glb', sound: 'gtr', spec: SPEC_GTR, whine: 1.4,   // o câmbio no eixo traseiro (GR6) assobia
    sheet: [['Motor', 'VR38DETT 3.8 V6 biturbo'], ['Potência', '570 cv a 6.800 rpm'], ['Torque', '637 N·m de 3.300 a 5.800 rpm'], ['Turbo', 'dois, até 14,5 psi (1 bar)'], ['0–100 km/h', '2,9 s · máxima 315 km/h'], ['Corte de giro', '7.100 rpm'], ['Tração', 'integral ATTESA E-TS (até 50% na frente)'], ['Câmbio', 'dupla embreagem de 6 marchas'], ['Peso', '1.752 kg']],
    bars: { Potência: 1, Aderência: 0.78, Drift: 0.75, Estabilidade: 0.95 },
    look: {
      paint: /^CarPaint$/, glass: n => n === 'Glass', brake: /^(Red_Light|Light\.001)$/, head: /^Light$/, covers: /^(LensGlass|Glass\.001)$/,
      wheel: o => /^wheel_[FR][LR]$/.test(o.name), tire: null, fixed: o => /^caliper_[FR][LR]$/.test(o.name),
      exhaust: [[0.555, 0.34, 0.92], [-0.555, 0.34, 0.92]], lights: 0.7, hl: { type: 'led', col: 0xe8efff, I: 74 },   // escape: duas saídas de cada lado
      dark: /^Titanium$/, darkColor: 0x121212,   // ponteiras do escape em preto (no modelo vinham claras demais)
    },
    paints: [['Branco Pérola', null, '#ecebe7'], ['Cinza Gun Metallic', 0x3c3f44], ['Azul Bayside', 0x1f4f9e], ['Laranja Katsura', 0xd8661c], ['Vermelho Vibrant', 0xa5121b], ['Preto Meteor', 0x0d0e10], ['Prata Ultimate', 0xb3b6ba]],
    credit: 'Modelo 3D "Nissan GTR R35" de Ciasny (CC BY 4.0), simplificado para a web.',
  },
  {
    id: 'demon', name: 'Dodge Challenger SRT Demon 170', brand: 'Dodge', short: 'Demon 170', year: 2023, tag: 'V8 com compressor, 1.039 cv',
    model: 'assets/demon.glb', sound: 'demon', spec: SPEC_DEMON, whine: 0.6,
    sheet: [['Motor', 'HEMI 6.2 V8 com compressor'], ['Potência', '1.039 cv (1.025 hp) a 6.500 rpm, com etanol E85'], ['Torque', '1.281 N·m a 4.200 rpm'], ['Compressor', 'parafuso duplo de 3,0 L, até 21,3 psi (1,5 bar)'], ['0–100 km/h', '1,7 s · 1/4 de milha em 8,91 s'], ['Corte de giro', '6.500 rpm'], ['Tração', 'traseira'], ['Câmbio', 'automático TorqueFlite de 8 marchas'], ['Peso', '1.939 kg']],
    bars: { Potência: 1, Aderência: 0.55, Drift: 1, Estabilidade: 0.4 },
    look: {
      paint: /^CarPaint$/, glass: n => n === 'window_2', brake: /^material_2(_0|_1)?$/, brakeSoft: true, head: /^material_1$/, headSoft: true, covers: /^Color_B02$/,
      wheel: o => /^wheel_[FR][LR]$/.test(o.name), tire: null, fixed: o => /^caliper_[FR][LR]$/.test(o.name),
      exhaust: [[0.52, 0.26, 0.99], [-0.52, 0.26, 0.99]], lights: 0.75, hl: { type: 'xenon' },   // uma saída larga de cada lado
    },
    paints: [['Preto Pitch Black', null, '#111214'], ['Vermelho TorRed', 0xc81d17], ['Laranja Go Mango', 0xe8621a], ['Roxo Plum Crazy', 0x4a1f6e], ['Verde F8', 0x2e4a2c], ['Cinza Destroyer', 0x56595c], ['Branco White Knuckle', 0xe7e7e3], ['Azul IndiGo', 0x1c2a6e]],
    credit: 'Modelo 3D "Dodge Demon HPE1200" de RPMRender (licença padrão do Sketchfab), simplificado para a web.',
  },
  {
    id: 'f812', name: 'Ferrari 812 Superfast', brand: 'Ferrari', short: '812', year: 2018, tag: 'V12 aspirado, 800 cv',
    model: 'assets/f812.glb', sound: 'f812', spec: SPEC_812, whine: 0.7,   // câmbio no eixo traseiro (transeixo)
    sheet: [['Motor', 'F140GA 6.5 V12 aspirado (65°)'], ['Potência', '800 cv a 8.500 rpm'], ['Torque', '718 N·m a 7.000 rpm (80% já a 3.500)'], ['0–100 km/h', '2,9 s · 0–200 em 7,9 s · máxima 340 km/h'], ['Corte de giro', '8.900 rpm'], ['Tração', 'traseira, com eixo traseiro que esterça'], ['Câmbio', 'dupla embreagem de 7 marchas'], ['Peso', '1.630 kg (47% na frente)']],
    bars: { Potência: 1, Aderência: 0.74, Drift: 0.92, Estabilidade: 0.62 },
    look: {
      paint: /Paint_Material/, glass: n => /Window_Material/.test(n), brake: /LightRear_Material/, brakeSoft: true, head: /LightA_Material/, headSoft: true, glassOpacity: 0.95,
      wheel: o => /^wheel_[FR][LR]$/.test(o.name), tire: null, fixed: null,
      exhaust: [[0.66, 0.32, 0.93], [-0.66, 0.32, 0.93]], lights: 0.95, hl: { type: 'led', col: 0xf4f6ff, I: 70 }, scale: 100,   // escape: duas saídas de cada lado
    },
    paints: [['Rosso Corsa', null, '#b3120f'], ['Giallo Modena', 0xf0b90b], ['Blu Tour de France', 0x1b2b63], ['Grigio Silverstone', 0x62666b], ['Nero Daytona', 0x0d0e10], ['Bianco Avus', 0xe8e8e4], ['Verde British Racing', 0x1c3a2a], ['Argento Nürburgring', 0xa9adb1]],
    credit: 'Modelo 3D "2018 Ferrari 812 Superfast" de Ddiaz Design (CC BY-NC-SA 4.0), simplificado para a web e distribuído sob a mesma licença.',
  },
  // Fiat Uno Mille e o Uno com escada: feitos com a frota do trânsito (mesmo modelo, ficha e luzes vêm de frota.js)
  {
    id: 'uno', fid: 'uno', name: 'Fiat Uno Mille Fire', brand: 'Fiat', short: 'Uno Mille', year: 2004, tag: 'Econômico e valente',
    model: null, sound: 'uno', spec: null, whine: 0.5,
    sheet: [['Motor', '1.0 8V Fire, 4 cilindros, aspirado'], ['Potência', '66 cv a 6.000 rpm (etanol)'], ['Torque', '93 N·m (9,5 kgfm) a 2.500 rpm'], ['0–100 km/h', '15 s · máxima 150 km/h'], ['Corte de giro', '6.500 rpm'], ['Tração', 'dianteira'], ['Câmbio', 'manual de 5 marchas'], ['Peso', '820 kg']],
    bars: { Potência: 0.12, Aderência: 0.35, Drift: 0.15, Estabilidade: 0.5 },
    look: null,
    paints: [['Branco Banchisa', 0xe9e9e6], ['Vermelho Alpine', 0xa3141a], ['Prata Bari', 0xb7babd], ['Preto Vesúvio', 0x121315], ['Azul Mônaco', 0x1e3c78], ['Verde Toscana', 0x1f4a32], ['Bege Savana', 0xc3ae86], ['Cinza Scandium', 0x5b5f64]].map(([n, c]) => [n, c, '#' + c.toString(16).padStart(6, '0')]),
    credit: 'Modelo 3D "PSX Fiat Uno 5-door" de Elite engineer (CC BY 4.0), com a escada, o rack e as cintas feitos para o jogo.',
  },
  {
    id: 'unoesc', fid: 'unoesc', name: 'Uno com escada', brand: 'Fiat', short: 'Uno com escada', year: 2004, tag: 'Sinistramente quebrado',
    model: null, sound: 'uno_esc', spec: null, whine: 0.9,
    sheet: [['Motor', '1.0 8V Fire, 4 cilindros (dizem)'], ['Potência', 'ninguém sabe'], ['Torque', 'sim'], ['Escada', 'é um foguete'], ['0–100 km/h', '1 s'], ['0–200 km/h', 'em primeira'], ['Máxima', '5.000 km/h (Mach 4)'], ['Freio', 'de 5.000 a 0 em 8 s'], ['Curva', 'até 5 g'], ['Tração', 'nas quatro (ninguém explica)'], ['Câmbio', 'manual de 5 marchas'], ['Carga', 'escada de alumínio de 2 lances, bandeirinha vermelha']],
    bars: { Potência: 1, Aderência: 1, Drift: 0.3, Estabilidade: 1 },
    look: null,
    paints: [['Branco Banchisa', 0xe9e9e6], ['Prata Bari', 0xb7babd], ['Vermelho Alpine', 0xa3141a], ['Bege Savana', 0xc3ae86], ['Cinza Scandium', 0x5b5f64]].map(([n, c]) => [n, c, '#' + c.toString(16).padStart(6, '0')]),
    credit: 'Modelo 3D "PSX Fiat Uno 5-door" de Elite engineer (CC BY 4.0), com a escada, o rack e as cintas feitos para o jogo.',
  },
];
export const carById = id => CARS.find(c => c.id === id) || CARS[0];
