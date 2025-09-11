/**
 * QPACK Compression Service - HTTP/3 header compression
 * Simplified implementation of QPACK static table compression
 */

export class QPACKCompressionService {
  constructor(options = {}) {
    this.options = options;
    this.staticTable = this._initializeStaticTable();
  }
  
  _initializeStaticTable() {
    return new Map([
      [':authority', 0],
      [':path', 1],
      [':method', 2],
      [':scheme', 3],
      [':status', 4],
      ['accept-charset', 15],
      ['accept-encoding', 16],
      ['accept-language', 17],
      ['accept-ranges', 18],
      ['accept', 19],
      ['access-control-allow-credentials', 20],
      ['access-control-allow-headers', 21],
      ['access-control-allow-methods', 22],
      ['access-control-allow-origin', 23],
      ['access-control-expose-headers', 24],
      ['access-control-request-headers', 25],
      ['access-control-request-method', 26],
      ['age', 27],
      ['allow', 28],
      ['authorization', 29],
      ['cache-control', 30],
      ['content-disposition', 31],
      ['content-encoding', 32],
      ['content-language', 33],
      ['content-length', 34],
      ['content-location', 35],
      ['content-range', 36],
      ['content-type', 37],
      ['cookie', 38],
      ['date', 39],
      ['etag', 40],
      ['expect', 41],
      ['expires', 42],
      ['from', 43],
      ['host', 44],
      ['if-match', 45],
      ['if-modified-since', 46],
      ['if-none-match', 47],
      ['if-range', 48],
      ['if-unmodified-since', 49],
      ['last-modified', 50],
      ['link', 51],
      ['location', 52],
      ['max-forwards', 53],
      ['proxy-authenticate', 54],
      ['proxy-authorization', 55],
      ['range', 56],
      ['referer', 57],
      ['refresh', 58],
      ['retry-after', 59],
      ['server', 60],
      ['set-cookie', 61],
      ['strict-transport-security', 62],
      ['transfer-encoding', 63],
      ['user-agent', 64],
      ['vary', 65],
      ['via', 66],
      ['www-authenticate', 67]
    ]);
  }
  
  encode(headers) {
    // Simplified QPACK encoding using static table
    const encoded = [];
    
    for (const [name, value] of Object.entries(headers)) {
      const index = this.staticTable.get(name.toLowerCase());
      if (index !== undefined) {
        // Use indexed header field
        encoded.push({ type: 'indexed', index, value });
      } else {
        // Use literal header field
        encoded.push({ type: 'literal', name, value });
      }
    }
    
    return Buffer.from(JSON.stringify(encoded));
  }
  
  decode(buffer) {
    try {
      const encoded = JSON.parse(buffer.toString());
      const headers = {};
      
      for (const field of encoded) {
        if (field.type === 'indexed') {
          const name = this._getHeaderNameByIndex(field.index);
          if (name) {
            headers[name] = field.value;
          }
        } else if (field.type === 'literal') {
          headers[field.name] = field.value;
        }
      }
      
      return headers;
    } catch {
      return {};
    }
  }
  
  _getHeaderNameByIndex(index) {
    for (const [name, idx] of this.staticTable.entries()) {
      if (idx === index) return name;
    }
    return null;
  }
}

export default QPACKCompressionService;