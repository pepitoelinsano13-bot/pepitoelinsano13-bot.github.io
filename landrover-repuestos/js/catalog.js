/**
 * Land Rover Repuestos - Catálogo y Base de Datos de Inventario
 * Con persistencia local y soporte para códigos propietarios NovaCode
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LRCatalog = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  const STORAGE_KEY = 'landrover_inventory_v1';

  // Catálogo base inicial con números de pieza OEM oficiales
  const DEFAULT_PARTS = [
    {
      id: "LR-101",
      oem: "RNB000740",
      name: "Fuelle de Suspensión Neumática Delantera",
      brand: "Delphi / Dunlop OEM",
      models: ["Discovery 3", "Discovery 4", "Range Rover Sport (2005-2013)"],
      category: "suspension",
      priceARS: 285000,
      priceUSD: 245,
      stock: 6,
      soldCount: 14,
      condition: "Nuevo OEM",
      description: "Fuelle neumático delantero completo con copelas y conexiones reforzadas. Resiste alta presión y torsión en uso off-road severo.",
      badge: "Más Vendido"
    },
    {
      id: "LR-102",
      oem: "LR023964",
      name: "Compresor de Suspensión Neumática AMK",
      brand: "AMK Germany Original",
      models: ["Discovery 3", "Discovery 4", "Range Rover Sport"],
      category: "suspension",
      priceARS: 920000,
      priceUSD: 790,
      stock: 3,
      soldCount: 8,
      condition: "Nuevo Original",
      description: "Compresor neumático de última generación AMK con relé y carcasa de montaje incluidos. Reemplazo directo para el viejo sistema Hitachi.",
      badge: "Original"
    },
    {
      id: "LR-103",
      oem: "LPX100590",
      name: "Filtro de Aceite Rotor Centrífugo Motor Td5",
      brand: "Mahle / Britpart OEM",
      models: ["Defender Td5", "Discovery 2 Td5"],
      category: "motor",
      priceARS: 38000,
      priceUSD: 32,
      stock: 18,
      soldCount: 42,
      condition: "Nuevo OEM",
      description: "Filtro centrífugo esencial para el circuito de lubricación del legendario motor 5 cilindros Td5 (Storm). Retiene partículas microscópicas.",
      badge: "Mantenimiento"
    },
    {
      id: "LR-104",
      oem: "LR013148",
      name: "Bomba de Agua con Junta Motor 2.7 / 3.0 TDV6",
      brand: "Pierburg OEM",
      models: ["Discovery 3 2.7", "Discovery 4 3.0", "Range Rover Sport TDV6"],
      category: "motor",
      priceARS: 195000,
      priceUSD: 168,
      stock: 5,
      soldCount: 19,
      condition: "Nuevo OEM",
      description: "Bomba de refrigerante de alta eficiencia con impulsor metálico reforzado para motores diésel V6.",
      badge: "Crítico"
    },
    {
      id: "LR-105",
      oem: "LR019627",
      name: "Juego de Pastillas de Freno Delanteras Brembo",
      brand: "Brembo Racing OEM",
      models: ["Range Rover Sport Supercharged", "Range Rover Vogue L322", "Discovery 4 V8"],
      category: "frenos",
      priceARS: 145000,
      priceUSD: 125,
      stock: 8,
      soldCount: 27,
      condition: "Nuevo",
      description: "Pastillas de freno cerámicas de compuesto sintético Brembo para calipers de 6 y 4 pistones. Máxima potencia de frenado sin ruidos.",
      badge: "High Performance"
    },
    {
      id: "LR-106",
      oem: "RTC4582",
      name: "Amortiguador de Dirección Heavy Duty",
      brand: "Old Man Emu / Terrafirma",
      models: ["Defender 90", "Defender 110", "Discovery 1", "Range Rover Classic"],
      category: "suspension",
      priceARS: 168000,
      priceUSD: 145,
      stock: 7,
      soldCount: 31,
      condition: "Nuevo HD",
      description: "Amortiguador reforzado para absorber impactos de piedras y surcos profundos en el volante. Indispensable para cubiertas 33\" y 35\".",
      badge: "Off-Road"
    },
    {
      id: "LR-107",
      oem: "LR006205",
      name: "Cojinete y Maza de Rueda Trasera con Sensor ABS",
      brand: "Timken / SKF OEM",
      models: ["Freelander 2 (2006-2015)", "Range Rover Evoque (2011-2018)"],
      category: "frenos",
      priceARS: 178000,
      priceUSD: 153,
      stock: 4,
      soldCount: 11,
      condition: "Nuevo OEM",
      description: "Maza de rueda blindada sellada con rodamiento de doble hilera y sensor magnético de velocidad de rueda integrado.",
      badge: "Seguridad"
    },
    {
      id: "LR-108",
      oem: "STC50419",
      name: "Snorkel Mantec Style Toma de Aire Elevada",
      brand: "Bearmach Expedition",
      models: ["Defender 90", "Defender 110", "Defender 130 300Tdi/Td5/Puma"],
      category: "accesorios",
      priceARS: 240000,
      priceUSD: 205,
      stock: 2,
      soldCount: 9,
      condition: "Nuevo",
      description: "Snorkel de polietileno LLDPE de alto impacto resistente a rayos UV. Permite vadeo profundo y toma de aire limpio en dunas y tierra.",
      badge: "Expedición"
    },
    {
      id: "LR-109",
      oem: "FTC5258",
      name: "Cruceta de Cardán Engrasable Heavy Duty",
      brand: "GKN Driveline Original",
      models: ["Defender", "Discovery 1", "Discovery 2", "Range Rover Classic"],
      category: "transmision",
      priceARS: 42000,
      priceUSD: 36,
      stock: 14,
      soldCount: 58,
      condition: "Nuevo OEM",
      description: "Cruceta de transmisión reforzada con grasera de lubricación en cruz. Reemplazo directo para cardanes delanteros y traseros.",
      badge: "Transmisión"
    },
    {
      id: "LR-110",
      oem: "XBC105120",
      name: "Óptica Delantera LED Crystal 7 Pulgadas Homologada",
      brand: "Wipac UK",
      models: ["Defender 90/110", "Series 3", "Range Rover Classic"],
      category: "iluminacion",
      priceARS: 215000,
      priceUSD: 185,
      stock: 5,
      soldCount: 22,
      condition: "Nuevo",
      description: "Faros LED de 7 pulgadas con luz diurna DRL halo y proyector bi-LED de alta intensidad. Gran alcance sin encandilar.",
      badge: "Upgrade LED"
    }
  ];

  class CatalogManager {
    constructor() {
      this.parts = [];
      this.load();
    }

    load() {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          this.parts = JSON.parse(saved);
        } else {
          this.parts = [...DEFAULT_PARTS];
          this.save();
        }
      } catch (e) {
        this.parts = [...DEFAULT_PARTS];
      }
    }

    save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.parts));
        window.dispatchEvent(new CustomEvent('lrcatalog:updated', { detail: this.parts }));
      } catch (e) {
        console.error("Error al guardar inventario:", e);
      }
    }

    getAll() {
      return [...this.parts];
    }

    getById(id) {
      return this.parts.find(p => p.id === id || p.oem === id);
    }

    getByOEM(oem) {
      const clean = oem.trim().toUpperCase();
      return this.parts.find(p => p.oem.toUpperCase() === clean);
    }

    addStock(idOrOEM, qty = 1) {
      const part = this.getById(idOrOEM);
      if (!part) return null;
      part.stock += qty;
      this.save();
      return part;
    }

    markSold(idOrOEM, qty = 1) {
      const part = this.getById(idOrOEM);
      if (!part) return null;
      if (part.stock > 0) {
        part.stock = Math.max(0, part.stock - qty);
        part.soldCount = (part.soldCount || 0) + qty;
        this.save();
        return { success: true, part, remaining: part.stock };
      }
      return { success: false, part, remaining: 0, reason: "Sin stock disponible" };
    }

    createOrUpdatePart(partData) {
      const existing = this.parts.find(p => p.id === partData.id || p.oem === partData.oem);
      if (existing) {
        Object.assign(existing, partData);
      } else {
        if (!partData.id) {
          partData.id = "LR-" + (100 + this.parts.length + 1);
        }
        this.parts.unshift(partData);
      }
      this.save();
      return partData;
    }

    deletePart(id) {
      this.parts = this.parts.filter(p => p.id !== id);
      this.save();
    }

    resetDefaults() {
      this.parts = [...DEFAULT_PARTS];
      this.save();
    }

    /**
     * Genera la URL codificada de NovaCode para un repuesto
     */
    getNovaCodeUrl(part) {
      const origin = window.location.origin + window.location.pathname.replace(/\/admin\.html$/, '/index.html');
      return `${origin}?part=${part.oem}`;
    }
  }

  return new CatalogManager();
});
