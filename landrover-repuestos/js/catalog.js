/**
 * Land Rover Repuestos - Catálogo y Base de Datos de Inventario
 * Con persistencia local y soporte para códigos propietarios NovaCode
 * (Sin piezas por defecto, listo para inventario real del usuario)
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LRCatalog = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  const STORAGE_KEY = 'landrover_inventory_v2';

  class CatalogManager {
    constructor() {
      this.parts = [];
      this.load();
    }

    load() {
      try {
        // Limpiar versiones viejas si existían
        localStorage.removeItem('landrover_inventory');
        localStorage.removeItem('landrover_inventory_v1');

        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved !== null) {
          this.parts = JSON.parse(saved);
        } else {
          this.parts = [];
          this.save();
        }
      } catch (e) {
        this.parts = [];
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
      if (!id) return null;
      const clean = id.trim().toUpperCase();
      return this.parts.find(p => (p.id && p.id.toUpperCase() === clean) || (p.oem && p.oem.toUpperCase() === clean));
    }

    getByOEM(oem) {
      if (!oem) return null;
      const clean = oem.trim().toUpperCase();
      return this.parts.find(p => p.oem && p.oem.toUpperCase() === clean);
    }

    createOrUpdatePart(partData) {
      const existingIdx = this.parts.findIndex(p =>
        (partData.oem && p.oem && p.oem.toUpperCase() === partData.oem.toUpperCase()) ||
        (partData.id && p.id && p.id.toUpperCase() === partData.id.toUpperCase())
      );

      const part = {
        id: partData.id || `LR-${Date.now().toString(36).toUpperCase()}`,
        oem: (partData.oem || '').trim().toUpperCase(),
        name: partData.name || 'Repuesto Land Rover',
        brand: partData.brand || 'OEM Land Rover',
        category: partData.category || 'general',
        priceARS: Number(partData.priceARS) || 0,
        priceUSD: Number(partData.priceUSD) || 0,
        stock: Number(partData.stock) >= 0 ? Number(partData.stock) : 0,
        soldCount: Number(partData.soldCount) || 0,
        condition: partData.condition || 'Nuevo Original',
        description: partData.description || '',
        models: Array.isArray(partData.models) ? partData.models : ['Defender', 'Discovery']
      };

      if (existingIdx >= 0) {
        this.parts[existingIdx] = { ...this.parts[existingIdx], ...part };
      } else {
        this.parts.push(part);
      }

      this.save();
      return part;
    }

    markSold(oemOrId, quantity = 1) {
      const part = this.getByOEM(oemOrId) || this.getById(oemOrId);
      if (!part) return { success: false, reason: 'Part not found' };
      if (part.stock < quantity) {
        return { success: false, reason: 'Insufficient stock', remaining: part.stock };
      }
      part.stock -= quantity;
      part.soldCount = (part.soldCount || 0) + quantity;
      this.save();
      return { success: true, remaining: part.stock, soldCount: part.soldCount };
    }

    addStock(oemOrId, quantity = 1) {
      const part = this.getByOEM(oemOrId) || this.getById(oemOrId);
      if (!part) return null;
      part.stock += quantity;
      this.save();
      return part;
    }

    getNovaCodeUrl(part) {
      const baseUrl = window.location.origin + window.location.pathname.replace(/\/admin\.html$/, '/index.html');
      return `${baseUrl}?part=${encodeURIComponent(part.oem)}`;
    }
  }

  return new CatalogManager();
});
