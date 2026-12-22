package com.luxurywristbrand.erp;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.widget.*;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * App launcher and location gate. Every open checks: signed in, agreed once,
 * location permission ("Allow all the time"), notifications and phone location on.
 * Anything missing shows a popup that cannot be skipped. When everything is fine
 * the location service is started (from this visible screen, as Android requires)
 * and the ERP opens. Admin logins are never tracked and go straight to the ERP.
 */
public final class DriverTrackingActivity extends Activity {
    private static final int REQ_FINE=11,REQ_BG=12,REQ_NOTIFY=13,REQ_SHOP=14,REQ_PAGE=15;
    private int attemptId=0;
    private boolean refreshed=false;
    private TextView status; private EditText email,password; private Button agree;
    private LinearLayout form,row;
    private AlertDialog dialog;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private TrackingApi api;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        api=new TrackingApi(this);
        int pad=(int)(16*getResources().getDisplayMetrics().density);
        ScrollView scroll=new ScrollView(this);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(pad,pad,pad,pad);
        scroll.addView(root);
        TextView title=new TextView(this);title.setText("Luxury Wrist Brand");title.setTextSize(20);root.addView(title);
        status=new TextView(this);status.setPadding(0,pad/2,0,pad/2);root.addView(status);

        form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);root.addView(form);
        email=new EditText(this);email.setHint("Mobile number or email");email.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);form.addView(email);
        password=new EditText(this);password.setHint("ERP password");password.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);form.addView(password);
        agree=new Button(this);agree.setText("Login");form.addView(agree);agree.setOnClickListener(v->signIn());

        row=new LinearLayout(this);row.setOrientation(LinearLayout.HORIZONTAL);row.setGravity(Gravity.END);root.addView(row);
        Button change=new Button(this);change.setText("Change login");change.setOnClickListener(v->{form.setVisibility(LinearLayout.VISIBLE);row.setVisibility(LinearLayout.GONE);status.setText("Sign in with the new staff login. Location then goes with the new login.");});
        row.addView(change);
        setContentView(scroll);
    }

    @Override protected void onResume(){super.onResume();check();}

    /** The gate: runs on every open and after every permission answer. */
    private void check(){
        if(isFinishing())return;
        if(dialog!=null&&dialog.isShowing())dialog.dismiss();
        if(fromPage()){pageLocation();return;}
        if(!api.hasSession()||!api.agreed()&&api.tracked()){
            form.setVisibility(LinearLayout.VISIBLE);row.setVisibility(LinearLayout.GONE);
            status.setText("");
            return;
        }
        form.setVisibility(LinearLayout.GONE);row.setVisibility(LinearLayout.VISIBLE);
        // Ask the server once per open whether location is wanted at all (Admin can switch
        // tracking off for everyone; then no location permission is asked).
        if(!refreshed){
            refreshed=true;status.setText("Opening…");
            worker.execute(()->{
                try{JSONObject me=api.rpc("lwb_track_me",new JSONObject());if(me.has("tracked"))api.setTracked(me.optBoolean("tracked"));}catch(Exception ignored){}
                runOnUiThread(()->{if(!isDestroyed())check();});
            });
            return;
        }
        if(!api.tracked()){ // Not tracked (all except drivers). The urgent task alarm still runs (TaskSirenService).
            // ERP pages use the location (shop pin, live location to a customer): ask once, "while using the app". Never blocks opening.
            if(!fineOk()&&!asked("shop")){askFine(REQ_SHOP);return;}
            if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED&&!asked("notify")){
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},REQ_NOTIFY);return;}
            if(fullScreenAsk())return;
            TaskSirenService.start(this);openErp();return;
        }
        stopService(new Intent(this,TaskSirenService.class)); // staff: DriverLocationService checks the alarm
        if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){
            if(shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)||!asked("fine"))
                requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION},REQ_FINE);
            else popup("Allow location","Settings > Permissions > Location > Allow.","Open",this::appSettings);
            return;
        }
        if(Build.VERSION.SDK_INT>=29&&checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)!=PackageManager.PERMISSION_GRANTED){
            popup("Allow all the time","Choose \"Allow all the time\" on the next screen.","Open",
                ()->{if(!asked("bg"))requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION},REQ_BG);else appSettings();});
            return;
        }
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            if(!asked("notify"))requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},REQ_NOTIFY);
            else popup("Allow notifications","Settings > Notifications > Allow.","Open",this::appSettings);
            return;
        }
        if(!locationOn()){
            popup("Turn on location","Phone location (GPS) is off.","Turn on",
                ()->startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)));
            return;
        }
        if(fullScreenAsk())return;
        try {
            Intent i=new Intent(this,DriverLocationService.class);
            if(Build.VERSION.SDK_INT>=26)startForegroundService(i);else startService(i);
        }catch(RuntimeException ex){status.setText("Could not start location. Close and open the app again.");return;}
        openErp();
    }

    /**
     * "Allow location" on an ERP page (lwb-driver-gps://location). Chrome can't open the permission popup itself:
     * Android stops popups started from the background service, so the page opens this visible screen instead.
     * Ends by itself, back to the ERP page.
     */
    private boolean fromPage(){Uri u=getIntent().getData();return u!=null&&"lwb-driver-gps".equals(u.getScheme())&&"location".equals(u.getHost());}
    private void pageLocation(){
        form.setVisibility(LinearLayout.GONE);row.setVisibility(LinearLayout.GONE);
        status.setText("Allow location, then go back to the ERP page.");
        if(!fineOk()){
            if(shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)||!asked("page"))askFine(REQ_PAGE);
            else popup("Allow location","Permissions > Location > Allow only while using the app. Keep \"Use precise location\" ON.","Open",this::appSettings);
            return;
        }
        if(!locationOn()){
            popup("Turn on location","Phone location (GPS) is off.","Turn on",
                ()->startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)));
            return;
        }
        finish();
    }
    private boolean fineOk(){return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED;}
    private void askFine(int code){requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION},code);}

    /** Android 14+: the urgent task alarm needs "full screen notifications" to open over the lock screen. Asked once. */
    private boolean fullScreenAsk(){
        if(Build.VERSION.SDK_INT<34)return false;
        if(getSystemService(android.app.NotificationManager.class).canUseFullScreenIntent()||asked("fsi"))return false;
        popup("Allow urgent task alarm","Turn ON \"Full screen notifications\" for LWB ERP, so an URGENT task can ring like an alarm.","Open",
            ()->{try{startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,Uri.fromParts("package",getPackageName(),null)));}catch(RuntimeException ex){appSettings();}});
        return true;
    }
    private boolean asked(String key){
        boolean was=getSharedPreferences("gps-gate",0).getBoolean(key,false);
        getSharedPreferences("gps-gate",0).edit().putBoolean(key,true).apply();
        return was;
    }
    private boolean locationOn(){
        LocationManager lm=(LocationManager)getSystemService(LOCATION_SERVICE);
        if(Build.VERSION.SDK_INT>=28)return lm.isLocationEnabled();
        return lm.isProviderEnabled(LocationManager.GPS_PROVIDER)||lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }
    private void appSettings(){
        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.fromParts("package",getPackageName(),null)));
    }
    /** One button, no Skip. Back closes the app; the popup comes again on next open. */
    private void popup(String title,String text,String button,Runnable action){
        status.setText(title);
        dialog=new AlertDialog.Builder(this).setTitle(title).setMessage(text).setCancelable(false)
            .setPositiveButton(button,(d,w)->action.run()).create();
        dialog.setOnKeyListener((d,code,ev)->{if(code==android.view.KeyEvent.KEYCODE_BACK){finish();return true;}return false;});
        dialog.show();
    }
    private void openErp(){
        // NEW_TASK is required: without it LauncherActivity restarts itself in a new task, the second
        // copy sees the first still alive, thinks the ERP is already open, and closes (app goes back to home).
        startActivity(new Intent(this,com.google.androidbrowserhelper.trusted.LauncherActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        finish();
    }

    private void signIn() {
        String e=email.getText().toString().trim(),p=password.getText().toString();
        if(e.isEmpty()||p.isEmpty()){status.setText("Enter your mobile number (or email) and password.");return;}
        final int attempt=++attemptId;
        agree.setEnabled(false);status.setText("Checking login…");
        worker.execute(()->{
            try {
                JSONObject me=api.login(e,p);
                if(me.optBoolean("tracked"))
                    api.rpc("lwb_gps_agree",new JSONObject().put("p_device",Build.MANUFACTURER+" "+Build.MODEL+" · Android "+Build.VERSION.RELEASE));
                api.setAgreed();
                runOnUiThread(()->{if(attempt!=attemptId||isDestroyed())return;agree.setEnabled(true);password.setText("");check();});
            }catch(Exception ex){runOnUiThread(()->{if(attempt!=attemptId||isDestroyed())return;agree.setEnabled(true);password.setText("");status.setText("Not signed in: "+ex.getMessage());});}
        });
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants) {
        super.onRequestPermissionsResult(request,permissions,grants);
        if(request==REQ_PAGE&&grants.length>0&&!fineOk()&&shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)){finish();return;} // said no: back to the page
        check();
    }
    @Override protected void onDestroy(){if(dialog!=null)dialog.dismiss();worker.shutdown();super.onDestroy();}
}
