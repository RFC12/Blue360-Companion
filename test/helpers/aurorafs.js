'use strict';
/* Sistema de archivos de ftp-srv que se porta como el FTP de Aurora: LIST ignora la ruta y lista la carpeta actual. */
const { FileSystem } = require('ftp-srv');

class AuroraFS extends FileSystem {
  list() { return super.list('.'); }
}
module.exports = { AuroraFS };
