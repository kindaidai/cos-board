import * as asyncFs from 'node:fs/promises';
import * as fs from 'node:fs';

export {asyncFs};

/**
 * @typedef {object} BackendFile
 * @property {() => Promise<fs.Stats>} stat
 * @property {(buffer: Buffer, offset: number, length: number, position: number|null) => Promise<{bytesRead:number}>} read
 * @property {(encoding?: BufferEncoding) => Promise<string|Buffer>} readFile
 * @property {(data: string) => Promise<void>} writeFile
 * @property {() => Promise<void>} sync
 * @property {() => Promise<void>} close
 *
 * @typedef {object} FsBackend
 * @property {(path: string, options?: fs.StatOptions) => Promise<fs.Stats|fs.BigIntStats>} lstat
 * @property {(path: string) => Promise<string[]>} readdir
 * @property {(path: string) => Promise<string>} realpath
 * @property {(from: string, to: string) => Promise<void>} rename
 * @property {(path: string) => Promise<void>} unlink
 * @property {(path: string, flags: string|number, mode?: number) => Promise<BackendFile>} open
 */

/** @type {FsBackend} */
export const syncFs={
  async lstat(path,options){return fs.lstatSync(path,options);},
  async readdir(path){return fs.readdirSync(path);},
  async realpath(path){return fs.realpathSync.native(path);},
  async rename(from,to){fs.renameSync(from,to);},
  async unlink(path){fs.unlinkSync(path);},
  async open(path,flags,mode){
    const fd=fs.openSync(path,flags,mode);
    return {
      async stat(){return fs.fstatSync(fd);},
      async read(buffer,offset,length,position){
        return {bytesRead:fs.readSync(fd,buffer,offset,length,position)};
      },
      async readFile(encoding){return fs.readFileSync(fd,encoding);},
      async writeFile(data){fs.writeFileSync(fd,data);},
      async sync(){fs.fsyncSync(fd);},
      async close(){fs.closeSync(fd);}
    };
  }
};
