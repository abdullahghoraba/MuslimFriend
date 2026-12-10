import { DownloadFileOptions, DownloadFileResult, Filesystem } from '@capacitor/filesystem';

/**
 * Filesystem.downloadFile that first makes the file's folder. On Android, downloadFile ignores `recursive` and fails
 * with ENOENT when the folder is not there yet: the first sura of every recording (and the first Shamarly page)
 * failed with «تعذّر التنزيل، تحقق من الاتصال» although the phone was online.
 */
export async function downloadFile(options: DownloadFileOptions): Promise<DownloadFileResult> {
  const folder = options.path.slice(0, options.path.lastIndexOf('/'));
  if (folder) {
    try {
      await Filesystem.mkdir({ path: folder, directory: options.directory, recursive: true });
    } catch {
      /* already there */
    }
  }
  return Filesystem.downloadFile(options);
}
