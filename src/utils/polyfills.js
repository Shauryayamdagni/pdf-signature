// Polyfills for Map/WeakMap.prototype.getOrInsertComputed
// This is a TC39 proposal feature used in modern PDF.js (v5/v6)
// which may be absent in Firefox ESR or older browser JS engines.

if (typeof Map !== 'undefined' && !Map.prototype.getOrInsertComputed) {
    Map.prototype.getOrInsertComputed = function (key, callback) {
        if (this.has(key)) {
            return this.get(key);
        }
        const value = callback(key);
        this.set(key, value);
        return value;
    };
}

if (typeof WeakMap !== 'undefined' && !WeakMap.prototype.getOrInsertComputed) {
    WeakMap.prototype.getOrInsertComputed = function (key, callback) {
        if (this.has(key)) {
            return this.get(key);
        }
        const value = callback(key);
        this.set(key, value);
        return value;
    };
}
