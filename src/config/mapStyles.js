export const MAP_STYLES = {
  // Same muted OSM look as the Dashboard map (Leaflet grayscale(0.9) contrast(0.85) filter).
  grey: {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, © Esri',
        maxzoom: 19
      }
    },
    layers: [{
      id: 'osm',
      type: 'raster',
      source: 'osm',
      paint: { 'raster-saturation': -0.9, 'raster-contrast': -0.15, 'raster-brightness-min': 0.05 }
    }]
  },
  streets: {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, © Esri',
        maxzoom: 19
      }
    },
    layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
  },
  satellite: {
    version: 8,
    sources: {
      satellite: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© Esri',
        maxzoom: 19
      }
    },
    layers: [{ id: 'satellite', type: 'raster', source: 'satellite' }]
  },
  terrain: {
    version: 8,
    sources: {
      terrain: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© Esri, HERE, Garmin, OpenStreetMap contributors',
        maxzoom: 19
      }
    },
    layers: [{ id: 'terrain', type: 'raster', source: 'terrain' }]
  },
  // The grey street map with its brightness inverted: dark land, light roads
  dark: {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, © Esri',
        maxzoom: 19
      }
    },
    layers: [{
      id: 'osm',
      type: 'raster',
      source: 'osm',
      paint: { 'raster-saturation': -1, 'raster-brightness-min': 0.42, 'raster-brightness-max': 0.07, 'raster-contrast': 0.1 }
    }]
  }
};

export const MAP_STYLE_NAMES = {
  grey: 'Grey',
  streets: 'Streets',
  satellite: 'Satellite',
  terrain: 'Terrain',
  dark: 'Dark'
};
