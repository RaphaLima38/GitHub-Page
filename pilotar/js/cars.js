// Carros do jogo: física, som, modelo 3D, pinturas e ficha técnica.
import { SPEC, SPEC_TYPER, SPEC_C63 } from './physics.js?v=2.5.0';

export const CARS = [
  {
    id: 'gt3rs', name: 'Porsche 911 GT3 RS', brand: 'Porsche', short: 'GT3 RS', year: 2023, tag: 'Feito para drift',
    model: 'assets/gt3rs.glb', sound: 'gt3rs', spec: SPEC, whine: 1,
    sheet: [['Motor', '4.0 boxer 6, aspirado'], ['Potência', '525 cv a 8.500 rpm'], ['Corte de giro', '9.000 rpm'], ['Tração', 'traseira'], ['Câmbio', 'PDK, trocas em 50 ms'], ['Peso', '1.430 kg']],
    bars: { Potência: 0.95, Aderência: 0.8, Drift: 0.95, Estabilidade: 0.55 },
    look: {
      paint: /carPaint/, glass: n => /glass/i.test(n) && !/blackGlass/.test(n), brake: /brakelight|taillight_running/, head: /headlight_high|led_lights/,
      wheel: o => /chrome_wheels_20x9/.test(o.name) && o.children.length, tire: o => /^Object_4\.?00\d$/.test(o.name), fixed: o => /brakedisc/.test(o.name) && o.children.length,
      exhaust: [0, 0.5, 1.25], lights: 0.95,
    },
    paints: [['Prata GT', null, '#b9bcc0'], ['Vermelho Guards', 0xa3121b], ['Azul Shark', 0x1f5fa8], ['Verde Python', 0x3f8a33], ['Amarelo Racing', 0xe8b800], ['Preto', 0x101113]],
    credit: 'Modelo 3D "Porsche GT3 RS" de Black Snow (CC BY 4.0), simplificado para a web.',
  },
  {
    id: 'typer', name: 'Honda Civic Type R', brand: 'Honda', short: 'Type R', year: 2023, tag: 'Feito para a pista',
    model: 'assets/civic-type-r.glb', sound: 'typer', spec: SPEC_TYPER, whine: 0,
    sheet: [['Motor', 'K20C1 2.0 turbo, 4 cilindros'], ['Potência', '329 cv a 6.500 rpm'], ['Corte de giro', '7.000 rpm'], ['Tração', 'dianteira'], ['Câmbio', 'manual de 6 marchas'], ['Peso', '1.430 kg']],
    bars: { Potência: 0.7, Aderência: 0.9, Drift: 0.35, Estabilidade: 0.9 },
    look: {
      paint: /Paint_Material/, glass: n => /Window_Material/.test(n), brake: /RED_GLASS/, head: /LightA_Material/, headSoft: true, glassOpacity: 0.95,
      wheel: o => /^wheel_[FR][LR]$/.test(o.name), tire: null, fixed: o => /^caliper_[FR][LR]$/.test(o.name),
      exhaust: [0, 0.38, 1.05], lights: 0.95, scale: 100,   // modelo em centímetros
    },
    paints: [['Branco Championship', null, '#ecebe6'], ['Vermelho Rallye', 0xb5121b], ['Azul Boost', 0x1d3f8f], ['Cinza Sonic', 0x80868e], ['Preto Cristal', 0x0f1012]],
    credit: 'Modelo 3D "2023 Honda Civic Type R" de Ddiaz Design (CC BY-NC-SA 4.0), simplificado para a web e distribuído sob a mesma licença.',
  },
  {
    id: 'c63', name: 'Mercedes-Benz C63 AMG', brand: 'Mercedes-AMG', short: 'C63 AMG', year: 2008, tag: 'V8 6.2 aspirado',
    model: 'assets/c63-amg.glb', sound: 'c63', spec: SPEC_C63, whine: 0,
    sheet: [['Motor', 'M156 6.2 V8, aspirado'], ['Potência', '457 cv a 6.800 rpm'], ['Corte de giro', '7.200 rpm'], ['Tração', 'traseira'], ['Câmbio', 'AMG SPEEDSHIFT de 7 marchas'], ['Peso', '1.730 kg']],
    bars: { Potência: 0.85, Aderência: 0.7, Drift: 0.9, Estabilidade: 0.6 },
    look: {
      paint: /^c63color$/, glass: n => n === 'vidrio', brake: /^c63luz_tras$/, brakeSoft: true, head: /^c63luz$/, headSoft: true, covers: /^c63luz2/,
      wheel: o => /^wheel_[FR][LR]$/.test(o.name), tire: null, fixed: o => /^caliper_[FR][LR]$/.test(o.name),
      exhaust: [[0.53, 0.28, 0.72], [-0.53, 0.28, 0.72]], lights: 0.55, scale: 100,   // 4 saídas, duas de cada lado
    },
    paints: [['Prata Iridium', null, '#a7aaad'], ['Preto Obsidiana', 0x0e0f11], ['Branco Calcita', 0xe9e9e6], ['Vermelho Fogo', 0x9e0f16], ['Azul Tanzanita', 0x1b2c5a], ['Cinza Palladium', 0x5d6166]],
    credit: 'Modelo 3D "2008 Mercedes-Benz C63 AMG" de Ddiaz Design (CC BY-NC-SA 4.0), simplificado para a web e distribuído sob a mesma licença.',
  },
];
export const carById = id => CARS.find(c => c.id === id) || CARS[0];
