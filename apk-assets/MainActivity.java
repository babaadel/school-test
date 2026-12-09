package com.babaadel.madrassety;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/* WebView في أندرويد لا ينفّذ window.print ولا يحفظ روابط التنزيل من نوع blob،
   فتستدعي الصفحة هذا الجسر (الشيفرة في أول index.html، تعمل فقط حين يوجد window.AndroidApp): الطباعة، حفظ الملفات في «التنزيلات»، وفتح الروابط الخارجية. */
public class MainActivity extends BridgeActivity {
    private FileOutputStream saveOut;
    private File saveFile;
    private String saveName;
    private String saveMime;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new AppBridge(), "AndroidApp");
            /* صفحة «تعذّر فتح التطبيق» تُحمَّل مباشرة من ملفات التطبيق (file:///android_asset) عند فشل تحميل الصفحة الرئيسية،
               فلا تعتمد على الشبكة ولا على خادم Capacitor المحلي ولا على عامل الخدمة. */
            this.bridge.setWebViewClient(new BridgeWebViewClient(this.bridge) {
                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (request != null && request.isForMainFrame()) {
                        view.loadUrl("file:///android_asset/public/error.html");
                        return;
                    }
                    super.onReceivedError(view, request, error);
                }
            });
        }
    }

    private void toast(final String msg) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show();
            }
        });
    }

    private static String safeName(String n) {
        String s = (n == null) ? "" : n.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_").trim();
        return s.length() == 0 ? "file" : s;
    }

    private void abortSave() {
        try {
            if (saveOut != null) saveOut.close();
        } catch (Exception ignored) {
        }
        saveOut = null;
        if (saveFile != null) {
            //noinspection ResultOfMethodCallIgnored
            saveFile.delete();
            saveFile = null;
        }
    }

    private void publish(File f, String name, String mime) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                final Uri out = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (out == null) throw new Exception("no uri");
                OutputStream os = getContentResolver().openOutputStream(out);
                InputStream is = new FileInputStream(f);
                byte[] buf = new byte[65536];
                int n;
                while ((n = is.read(buf)) > 0) os.write(buf, 0, n);
                is.close();
                os.close();
                //noinspection ResultOfMethodCallIgnored
                f.delete();
                toast("تم الحفظ في مجلد التنزيلات: " + name);
                if ("application/pdf".equals(mime)) {
                    final String m = mime;
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                Intent i = new Intent(Intent.ACTION_VIEW);
                                i.setDataAndType(out, m);
                                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                                startActivity(i);
                            } catch (Exception ignored) {
                            }
                        }
                    });
                }
            } else {
                final Uri u = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", f);
                final String m = mime;
                final String nm = name;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Intent s = new Intent(Intent.ACTION_SEND);
                            s.setType(m);
                            s.putExtra(Intent.EXTRA_STREAM, u);
                            s.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            startActivity(Intent.createChooser(s, nm));
                        } catch (Exception ignored) {
                        }
                    }
                });
            }
        } catch (Exception e) {
            toast("تعذّر حفظ الملف");
        }
    }

    public class AppBridge {
        @JavascriptInterface
        public void printPage(final String title) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        String name = (title == null || title.length() == 0) ? "مدرستي" : title;
                        PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                        PrintDocumentAdapter adapter = bridge.getWebView().createPrintDocumentAdapter(name);
                        pm.print(name, adapter, new PrintAttributes.Builder().build());
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "تعذّر فتح نافذة الطباعة", Toast.LENGTH_LONG).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public void saveBegin(String name, String mime) {
            try {
                abortSave();
                saveName = safeName(name);
                saveMime = (mime == null || mime.length() == 0) ? "application/octet-stream" : mime;
                File dir = new File(getCacheDir(), "exports");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                saveFile = new File(dir, System.currentTimeMillis() + "_" + saveName);
                saveOut = new FileOutputStream(saveFile);
            } catch (Exception e) {
                saveOut = null;
            }
        }

        @JavascriptInterface
        public void saveChunk(String b64) {
            if (saveOut == null) return;
            try {
                saveOut.write(Base64.decode(b64, Base64.DEFAULT));
            } catch (Exception e) {
                abortSave();
            }
        }

        @JavascriptInterface
        public void saveAbort() {
            abortSave();
        }

        @JavascriptInterface
        public void saveEnd() {
            if (saveOut == null) return;
            try {
                saveOut.close();
            } catch (Exception ignored) {
            }
            saveOut = null;
            File f = saveFile;
            saveFile = null;
            if (f != null) publish(f, saveName, saveMime);
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            if (url == null) return;
            String u = url.toLowerCase();
            if (!(u.startsWith("https://") || u.startsWith("http://") || u.startsWith("mailto:") || u.startsWith("tel:") || u.startsWith("whatsapp:")))
                return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                    } catch (Exception ignored) {
                    }
                }
            });
        }
    }
}
