package io.github.lorgorath.formationsit;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Checks the AI news every hour, even with the app closed, and notifies according to the settings
 * chosen in the "Veille" tab. Same rules as veille-regles.js (time, day, quiet hours, keywords).
 */
public class VeilleJob extends JobService {
    static final String PREFS = "veille";
    static final int JOB = 1;
    static final String CHANNEL = "veille";

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            try { check(this); } catch (Exception e) { /* retried at the next run */ }
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return true; }

    static JSONObject settings(Context c) {
        try {
            return new JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("reglages", "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        if ("jamais".equals(settings(c).optString("freq", "quotidien"))) { js.cancel(JOB); return; }
        if (js.getPendingJob(JOB) != null) return;
        js.schedule(new JobInfo.Builder(JOB, new ComponentName(c, VeilleJob.class))
                .setPeriodic(60 * 60 * 1000L)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build());
    }

    static boolean notificationsAllowed(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        return nm != null && nm.areNotificationsEnabled();
    }

    static void notify(Context c, String title, String body, int count) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Veille IA", NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(c, MainActivity.class).putExtra("hash", "actus").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_notif)
                .setColor(0xFFFF2E7E)
                .setContentTitle(title)
                .setContentText(body.split("\n")[0])
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(pi)
                .setAutoCancel(true);
        if (count > 0) b.setNumber(count);
        nm.notify(7, b.build());
    }

    // ---- rules (port of veille-regles.js) ----
    static String fold(String s) {
        return Normalizer.normalize(s == null ? "" : s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase();
    }

    static int minutes(String hm) {
        try {
            String[] p = hm.split(":");
            return Integer.parseInt(p[0].trim()) * 60 + Integer.parseInt(p[1].trim());
        } catch (Exception e) {
            return 0;
        }
    }

    static boolean match(JSONObject item, JSONObject p) {
        JSONArray off = p.optJSONArray("off");
        if (off != null) for (int i = 0; i < off.length(); i++) if (off.optString(i).equals(item.optString("s"))) return false;
        // Categories (empty = all); an article without category (older data) is never filtered out.
        JSONArray cats = p.optJSONArray("cats"), ic = item.optJSONArray("c");
        if (cats != null && cats.length() > 0 && ic != null && ic.length() > 0) {
            boolean any = false;
            for (int i = 0; i < ic.length() && !any; i++)
                for (int j = 0; j < cats.length(); j++) if (cats.optString(j).equals(ic.optString(i))) { any = true; break; }
            if (!any) return false;
        }
        List<String> ks = new ArrayList<>();
        for (String k : p.optString("kw", "").split("[,;\n]")) {
            String f = fold(k).trim();
            if (!f.isEmpty()) ks.add(f.replaceAll("[^a-z0-9]+", " ").trim());
        }
        if (!p.optBoolean("only", false) || ks.isEmpty()) return true;
        String text = " " + fold(item.optString("t") + " " + item.optString("r")).replaceAll("[^a-z0-9]+", " ") + " ";
        for (String k : ks) if (text.contains(" " + k)) return true;
        return false;
    }

    static void check(Context c) throws Exception {
        JSONObject p = settings(c);
        String freq = p.optString("freq", "quotidien");
        if ("jamais".equals(freq) || !notificationsAllowed(c)) return;
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        ZoneId zone;
        try { zone = ZoneId.of(p.optString("tz", "Europe/Paris")); } catch (Exception e) { zone = ZoneId.of("Europe/Paris"); }
        ZonedDateTime now = ZonedDateTime.now(zone);
        String today = now.toLocalDate().toString();
        int min = now.getHour() * 60 + now.getMinute();
        if (p.optBoolean("calme", true)) {
            int de = minutes(p.optString("de", "22:00")), a = minutes(p.optString("a", "07:00"));
            boolean quiet = de <= a ? (min >= de && min < a) : (min >= de || min < a);
            if (quiet) return;
        }
        String lastDay = sp.getString("jour", "");
        long lastAt = sp.getLong("a", 0);
        if ("chaque".equals(freq)) {
            if (lastAt != 0 && System.currentTimeMillis() - lastAt < 3 * 3600_000L) return;
        } else {
            if (today.equals(lastDay) || min < minutes(p.optString("heure", "08:00"))) return;
            if ("hebdo".equals(freq) && now.getDayOfWeek().getValue() % 7 != p.optInt("jour", 1)) return;
        }

        JSONObject data = new JSONObject(download(MainActivity.SITE + "actus.json"));
        Set<String> sent = new HashSet<>();
        JSONArray seen = p.optJSONArray("seen");
        if (seen != null) for (int i = 0; i < seen.length(); i++) sent.add(seen.optString(i));
        JSONArray old = new JSONArray(sp.getString("envoyes", "[]"));
        for (int i = 0; i < old.length(); i++) sent.add(old.optString(i));
        String since = LocalDate.now(ZoneOffset.UTC).minusDays("hebdo".equals(freq) ? 8 : 3).toString();

        JSONArray items = data.getJSONArray("items");
        List<JSONObject> list = new ArrayList<>();
        for (int i = 0; i < items.length(); i++) {
            JSONObject x = items.getJSONObject(i);
            if (!sent.contains(x.optString("id")) && x.optString("vu").compareTo(since) >= 0 && match(x, p)) list.add(x);
        }
        if (list.isEmpty()) return;

        JSONArray sources = data.optJSONArray("sources");
        StringBuilder body = new StringBuilder();
        for (int i = 0; i < Math.min(3, list.size()); i++) {
            JSONObject x = list.get(i);
            String name = "";
            if (sources != null) for (int j = 0; j < sources.length(); j++)
                if (sources.getJSONObject(j).optString("id").equals(x.optString("s"))) name = sources.getJSONObject(j).optString("nom");
            if (body.length() > 0) body.append("\n");
            body.append("• ").append(x.optString("t")).append(name.isEmpty() ? "" : " (" + name + ")");
        }
        int n = list.size();
        if (n > 3) body.append("\n… et ").append(n - 3).append(n > 4 ? " autres" : " autre");
        notify(c, n == 1 ? "Veille IA : 1 nouvel article" : "Veille IA : " + n + " nouveaux articles", body.toString(), n);

        for (JSONObject x : list) old.put(x.optString("id"));
        JSONArray keep = new JSONArray();
        for (int i = Math.max(0, old.length() - 1500); i < old.length(); i++) keep.put(old.optString(i));
        sp.edit().putString("jour", today).putLong("a", Instant.now().toEpochMilli()).putString("envoyes", keep.toString()).apply();
    }

    static String download(String address) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(address + "?t=" + System.currentTimeMillis()).openConnection();
        con.setConnectTimeout(20000);
        con.setReadTimeout(30000);
        con.setUseCaches(false);
        try (InputStream in = con.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int r;
            while ((r = in.read(buf)) > 0) out.write(buf, 0, r);
            return out.toString("UTF-8");
        } finally {
            con.disconnect();
        }
    }
}
