package app.nero.runtime;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Gemeinsame Android-Hülle für alle Nero-Anwendungen.
 * Lädt die lokale, eigenständige Web-App (assets/app/index.html) in einem WebView
 * und stellt der JavaScript-Seite eine schmale Brücke (window.NeroAndroid) bereit:
 *   appVersion(), toast(), isAppInstalled(), openApp(), openUrl(),
 *   openFile(), saveFile(), shareFile(), printHtml()
 */
public class MainActivity extends Activity {
    private WebView webView;
    private WebView printWebView = null;
    private String pendingFileRequestId = null;
    private String pendingSaveRequestId = null;
    private String pendingSaveName = null;
    private String pendingSaveMime = null;
    private String pendingSaveBase64 = null;
    private String pendingSaveSubdir = null;

    private static final int REQ_OPEN = 9001;
    private static final int REQ_SAVE_PERM = 9002;
    private static final long MAX_FILE_BYTES = 64L * 1024L * 1024L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        FrameLayout root = new FrameLayout(this);
        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        webView.setBackgroundColor(0xFF070A09);
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new Bridge(), "NeroAndroid");
        root.addView(webView);
        setContentView(root);
        webView.loadUrl("file:///android_asset/app/index.html");
    }

    private JSONObject errorObject(String message) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", false);
            o.put("error", message == null ? "Unbekannter Fehler" : message);
        } catch (Exception e) {
            // ignore
        }
        return o;
    }

    private void resolve(final String requestId, final JSONObject payload) {
        final String js = "window.__neroNativeResolve && window.__neroNativeResolve("
                + JSONObject.quote(requestId) + "," + JSONObject.quote(payload.toString()) + ")";
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) webView.evaluateJavascript(js, null);
            }
        });
    }

    private void doSave(String requestId, String name, String mime, byte[] bytes, String subdir) {
        try {
            String safeSub = subdir == null ? "" : subdir.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
            String displayPath;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, name);
                v.put(MediaStore.Downloads.MIME_TYPE, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                String rel = android.os.Environment.DIRECTORY_DOWNLOADS + (safeSub.isEmpty() ? "" : "/" + safeSub);
                v.put(MediaStore.Downloads.RELATIVE_PATH, rel);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("Medienspeicher nicht verfügbar");
                OutputStream os = getContentResolver().openOutputStream(uri);
                if (os == null) throw new Exception("Datei konnte nicht geöffnet werden");
                os.write(bytes);
                os.flush();
                os.close();
                displayPath = "Download/" + (safeSub.isEmpty() ? "" : safeSub + "/") + name;
            } else {
                File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(
                        android.os.Environment.DIRECTORY_DOWNLOADS), safeSub);
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("Download-Ordner nicht beschreibbar");
                File out = new File(dir, name);
                FileOutputStream fos = new FileOutputStream(out);
                fos.write(bytes);
                fos.flush();
                fos.close();
                displayPath = out.getAbsolutePath();
            }
            JSONObject r = new JSONObject();
            r.put("ok", true);
            r.put("name", name);
            r.put("path", displayPath);
            resolve(requestId, r);
        } catch (Exception e) {
            resolve(requestId, errorObject("Speichern fehlgeschlagen: " + e.getMessage()));
        }
    }

    private class Bridge {
        @JavascriptInterface
        public String appVersion() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info.versionName == null ? "" : info.versionName;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void toast(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Toast.makeText(MainActivity.this, text, Toast.LENGTH_SHORT).show();
                    } catch (Exception e) {
                        // ignore
                    }
                }
            });
        }

        @JavascriptInterface
        public boolean isAppInstalled(String pkg) {
            try {
                getPackageManager().getPackageInfo(pkg, 0);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openApp(final String pkg) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent i = getPackageManager().getLaunchIntentForPackage(pkg);
                        if (i != null) {
                            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(i);
                        }
                    } catch (Exception e) {
                        // ignore
                    }
                }
            });
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    } catch (Exception e) {
                        // ignore
                    }
                }
            });
        }

        @JavascriptInterface
        public void openFile(final String requestId, final String mime) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingFileRequestId = requestId;
                    try {
                        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        i.addCategory(Intent.CATEGORY_OPENABLE);
                        i.setType(mime == null || mime.isEmpty() ? "*/*" : mime);
                        startActivityForResult(i, REQ_OPEN);
                    } catch (Exception e) {
                        pendingFileRequestId = null;
                        resolve(requestId, errorObject("Dateiauswahl konnte nicht geöffnet werden: " + e.getMessage()));
                    }
                }
            });
        }

        @JavascriptInterface
        public void saveFile(final String requestId, final String name, final String mime,
                             final String base64, final String subdir) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                        if (Build.VERSION.SDK_INT < 29
                                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                            pendingSaveRequestId = requestId;
                            pendingSaveName = name;
                            pendingSaveMime = mime;
                            pendingSaveBase64 = base64;
                            pendingSaveSubdir = subdir;
                            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_SAVE_PERM);
                            return;
                        }
                        doSave(requestId, name, mime, bytes, subdir);
                    } catch (Exception e) {
                        resolve(requestId, errorObject("Speichern fehlgeschlagen: " + e.getMessage()));
                    }
                }
            });
        }

        @JavascriptInterface
        public void shareFile(final String requestId, final String name, final String mime, final String base64) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                        Uri shareUri = null;
                        if (Build.VERSION.SDK_INT >= 29) {
                            ContentValues v = new ContentValues();
                            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
                            v.put(MediaStore.Downloads.MIME_TYPE, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                            v.put(MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/Nero");
                            shareUri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                            if (shareUri != null) {
                                OutputStream os = getContentResolver().openOutputStream(shareUri);
                                if (os != null) {
                                    os.write(bytes);
                                    os.flush();
                                    os.close();
                                }
                            }
                        }
                        if (shareUri == null) {
                            resolve(requestId, errorObject("Teilen erfordert Android 10 oder neuer"));
                            return;
                        }
                        Intent send = new Intent(Intent.ACTION_SEND);
                        send.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                        send.putExtra(Intent.EXTRA_STREAM, shareUri);
                        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(send, "Teilen"));
                        JSONObject r = new JSONObject();
                        r.put("ok", true);
                        r.put("path", "Download/Nero/" + name);
                        resolve(requestId, r);
                    } catch (Exception e) {
                        resolve(requestId, errorObject("Teilen fehlgeschlagen: " + e.getMessage()));
                    }
                }
            });
        }

        @JavascriptInterface
        public void printHtml(final String requestId, final String base64Html, final String jobName) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        String html = new String(Base64.decode(base64Html, Base64.DEFAULT), "UTF-8");
                        final WebView pw = new WebView(MainActivity.this);
                        pw.setLayoutParams(new ViewGroup.LayoutParams(1, 1));
                        if (webView.getParent() instanceof ViewGroup) {
                            ((ViewGroup) webView.getParent()).addView(pw);
                        }
                        pw.getSettings().setJavaScriptEnabled(false);
                        printWebView = pw;
                        pw.setWebViewClient(new WebViewClient() {
                            @Override
                            public void onPageFinished(WebView view, String url) {
                                try {
                                    PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                                    String job = (jobName == null || jobName.isEmpty()) ? "Nero Dokument" : jobName;
                                    pm.print(job, view.createPrintDocumentAdapter(job), new PrintAttributes.Builder().build());
                                    JSONObject r = new JSONObject();
                                    r.put("ok", true);
                                    r.put("name", jobName);
                                    resolve(requestId, r);
                                } catch (Exception e) {
                                    resolve(requestId, errorObject("Drucken fehlgeschlagen: " + e.getMessage()));
                                }
                            }
                        });
                        pw.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
                    } catch (Exception e) {
                        resolve(requestId, errorObject("Drucken fehlgeschlagen: " + e.getMessage()));
                    }
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_OPEN) return;
        String rid = pendingFileRequestId;
        pendingFileRequestId = null;
        if (rid == null) return;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            JSONObject r = new JSONObject();
            try {
                r.put("cancelled", true);
            } catch (Exception e) {
                // ignore
            }
            resolve(rid, r);
            return;
        }
        Uri uri = data.getData();
        try {
            String name = "Datei";
            Cursor c = null;
            try {
                c = getContentResolver().query(uri, null, null, null, null);
                if (c != null && c.moveToFirst()) {
                    int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0) {
                        String n = c.getString(idx);
                        if (n != null && !n.isEmpty()) name = n;
                    }
                }
            } finally {
                if (c != null) c.close();
            }
            InputStream is = getContentResolver().openInputStream(uri);
            if (is == null) throw new Exception("Datei nicht lesbar");
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            long total = 0;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > MAX_FILE_BYTES) {
                    is.close();
                    resolve(rid, errorObject("Datei ist zu groß (max. 64 MB)"));
                    return;
                }
                bos.write(buf, 0, n);
            }
            is.close();
            JSONObject r = new JSONObject();
            r.put("ok", true);
            r.put("name", name);
            r.put("data", Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP));
            resolve(rid, r);
        } catch (Exception e) {
            resolve(rid, errorObject("Datei konnte nicht gelesen werden: " + e.getMessage()));
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_SAVE_PERM) return;
        String rid = pendingSaveRequestId;
        if (rid == null) return;
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (granted) {
            try {
                doSave(rid, pendingSaveName, pendingSaveMime, Base64.decode(pendingSaveBase64, Base64.DEFAULT), pendingSaveSubdir);
            } catch (Exception e) {
                resolve(rid, errorObject("Speichern fehlgeschlagen: " + e.getMessage()));
            }
        } else {
            resolve(rid, errorObject("Speicherberechtigung wurde verweigert"));
        }
        pendingSaveRequestId = null;
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (printWebView != null) {
            try {
                ((ViewGroup) printWebView.getParent()).removeView(printWebView);
            } catch (Exception e) {
                // ignore
            }
            printWebView = null;
        }
        super.onDestroy();
    }
}
