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
import android.content.pm.ResolveInfo;
import android.graphics.Insets;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.method.LinkMovementMethod;
import android.text.method.PasswordTransformationMethod;
import android.text.style.ClickableSpan;
import android.text.style.StyleSpan;
import android.text.style.TypefaceSpan;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * App launcher and location gate. Nobody signed in: the home screen, then the login screen
 * (layout/gate.xml, same look as the website). A signed-in person never sees them.
 * Every open checks: signed in, location notice accepted,
 * location permission ("Allow all the time"), notifications and phone location on.
 * Anything missing shows a popup that cannot be skipped. When everything is fine
 * the location service is started (from this visible screen, as Android requires)
 * and the ERP opens. Admin logins are never tracked and go straight to the ERP.
 */
public final class DriverTrackingActivity extends Activity {
    private static final int REQ_FINE=11,REQ_BG=12,REQ_NOTIFY=13,REQ_SHOP=14,REQ_PAGE=15;
    private int attemptId=0;
    private boolean refreshed=false;
    private View root,home,login,loginHead,notice,wait,change;
    private TextView status,loginError,show; private EditText email,password; private CheckBox agreeBox;
    private Button signIn,noticeAgree;
    /** The login screen was opened (Sign In, or Change login): it stays until signed in or Back. */
    private boolean loginOpen=false;
    private Object backCallback;
    private AlertDialog dialog;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private TrackingApi api;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        api=new TrackingApi(this);
        loginOpen=state!=null&&state.getBoolean("login");
        setContentView(R.layout.gate);
        root=findViewById(R.id.root);home=findViewById(R.id.home);login=findViewById(R.id.login);loginHead=findViewById(R.id.login_head);
        notice=findViewById(R.id.notice);wait=findViewById(R.id.wait);status=findViewById(R.id.status);change=findViewById(R.id.change_login);
        email=findViewById(R.id.email);password=findViewById(R.id.password);show=findViewById(R.id.show_password);
        agreeBox=findViewById(R.id.agree_box);loginError=findViewById(R.id.login_error);signIn=findViewById(R.id.sign_in);
        noticeAgree=findViewById(R.id.notice_agree);

        findViewById(R.id.home_sign_in).setOnClickListener(v->openLogin());
        findViewById(R.id.home_privacy).setOnClickListener(v->web("privacy.html"));
        findViewById(R.id.home_terms).setOnClickListener(v->web("terms.html"));
        findViewById(R.id.forgot).setOnClickListener(v->web("login.html"));
        findViewById(R.id.first_time).setOnClickListener(v->web("login.html?first="));
        change.setOnClickListener(v->openLogin());
        signIn.setOnClickListener(v->signIn());
        password.setOnEditorActionListener((v,id,ev)->{if(id!=EditorInfo.IME_ACTION_DONE)return false;signIn();return true;});
        show.setOnClickListener(v->showPassword(password.getTransformationMethod()!=null));
        String privacy=getString(R.string.privacy),terms=getString(R.string.terms);
        agreeBox.setText(links(getString(R.string.agree_text,privacy,terms),privacy,"privacy.html",terms,"terms.html"));
        agreeBox.setMovementMethod(LinkMovementMethod.getInstance());
        agreeBox.setOnCheckedChangeListener((b,on)->{if(on)loginError(null);});

        ((TextView)findViewById(R.id.notice_text)).setText(bold(R.string.notice_text));
        ((TextView)findViewById(R.id.notice_policy)).setText(bold(R.string.notice_policy));
        noticeAgree.setOnClickListener(v->agreeNotice());
        findViewById(R.id.notice_later).setOnClickListener(v->finish());
        edges();
    }
    @Override protected void onSaveInstanceState(Bundle out){super.onSaveInstanceState(out);out.putBoolean("login",loginOpen);}

    /** One screen at a time. */
    private void screen(View s){
        for(View v:new View[]{home,login,notice,wait})v.setVisibility(v==s?View.VISIBLE:View.GONE);
        boolean dark=s==login;
        if(Build.VERSION.SDK_INT>=30){
            int light=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
            WindowInsetsController c=getWindow().getInsetsController();
            if(c!=null)c.setSystemBarsAppearance((dark?0:light)|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,light|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }
        // Back on the login screen goes to the home screen (Android 13+ asks for a callback; onBackPressed is for older phones).
        if(Build.VERSION.SDK_INT>=33){
            OnBackInvokedDispatcher d=getOnBackInvokedDispatcher();
            if(dark&&backCallback==null){OnBackInvokedCallback b=this::closeLogin;backCallback=b;d.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT,b);}
            else if(!dark&&backCallback!=null){d.unregisterOnBackInvokedCallback((OnBackInvokedCallback)backCallback);backCallback=null;}
        }
    }
    @Override public void onBackPressed(){if(login.getVisibility()==View.VISIBLE)closeLogin();else super.onBackPressed();}
    private void openLogin(){loginOpen=true;check();}
    private void closeLogin(){loginOpen=false;attemptId++;signIn.setEnabled(true);password.setText("");loginError(null);hideKeyboard();check();}
    private void hideKeyboard(){
        InputMethodManager m=(InputMethodManager)getSystemService(INPUT_METHOD_SERVICE);
        if(m!=null)m.hideSoftInputFromWindow(root.getWindowToken(),0);
    }

    /** Android 11+: screens go behind the status and navigation bars, so keep the content clear of both and of the keyboard. */
    private void edges(){
        if(Build.VERSION.SDK_INT<30)return;
        getWindow().setDecorFitsSystemWindows(false);
        getWindow().setStatusBarColor(0);getWindow().setNavigationBarColor(0);
        root.setOnApplyWindowInsetsListener((v,in)->{
            Insets b=in.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()),k=in.getInsets(WindowInsets.Type.ime());
            root.setPadding(b.left,0,b.right,Math.max(b.bottom,k.bottom));
            home.setPadding(0,b.top,0,0);notice.setPadding(0,b.top,0,0);loginHead.setPadding(0,b.top,0,0);
            return WindowInsets.CONSUMED;
        });
    }

    /** A website page in a browser tab over the app. Named browser: without it Android would send our own link back to this app. */
    private void web(String page){
        Intent i=new Intent(Intent.ACTION_VIEW,Uri.parse("https://"+getString(R.string.host_name)+"/"+page));
        Bundle tab=new Bundle();tab.putBinder("android.support.customtabs.extra.SESSION",null);i.putExtras(tab);
        String browser=null;
        for(ResolveInfo r:getPackageManager().queryIntentServices(new Intent("android.support.customtabs.action.CustomTabsService"),0)){
            String p=r.serviceInfo.packageName;
            if(browser==null||"com.android.chrome".equals(p))browser=p;
        }
        if(browser!=null)i.setPackage(browser);
        try{startActivity(i);}catch(RuntimeException ex){Toast.makeText(this,"No browser found. Install Chrome.",Toast.LENGTH_LONG).show();}
    }
    private CharSequence links(String text,String a,String pageA,String b,String pageB){
        SpannableString s=new SpannableString(text);
        link(s,text.indexOf(a),a.length(),pageA);link(s,text.indexOf(b),b.length(),pageB);
        return s;
    }
    /** The <b> parts in the real bold font (Android only thickens the normal one a little). */
    private CharSequence bold(int text){
        SpannableString s=new SpannableString(getText(text));
        if(Build.VERSION.SDK_INT>=28)for(StyleSpan b:s.getSpans(0,s.length(),StyleSpan.class)){
            s.setSpan(new TypefaceSpan(getResources().getFont(R.font.montserrat_700)),s.getSpanStart(b),s.getSpanEnd(b),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            s.removeSpan(b);
        }
        return s;
    }
    private void link(SpannableString s,int at,int length,String page){
        s.setSpan(new ClickableSpan(){@Override public void onClick(View v){v.cancelPendingInputEvents();web(page);}},at,at+length,Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }
    private void showPassword(boolean visible){
        int at=password.getSelectionEnd();
        password.setTransformationMethod(visible?null:PasswordTransformationMethod.getInstance());
        password.setSelection(Math.max(0,at));show.setText(visible?R.string.hide:R.string.show);
    }
    private void loginError(String text){loginError.setText(text);loginError.setVisibility(text==null?View.GONE:View.VISIBLE);}

    @Override protected void onResume(){super.onResume();check();}

    /** The gate: runs on every open and after every permission answer. */
    private void check(){
        if(isFinishing())return;
        if(dialog!=null&&dialog.isShowing())dialog.dismiss();
        if(fromPage()){pageLocation();return;}
        // A shared ERP link: nobody signed in to the app = open it as it is (set password, order page). Signed in = location check first.
        if(erpLink()!=null&&!loginOpen&&!api.hasSession()){screen(wait);openErp();return;}
        if(loginOpen||!api.hasSession()||!api.agreed()&&api.tracked()){
            screen(loginOpen?login:home);
            return;
        }
        screen(wait);change.setVisibility(View.VISIBLE);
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
        if(!api.tracked()){ // Not tracked (Admin). The urgent task alarm still runs (TaskSirenService).
            // ERP pages use the location (shop pin, live location to a customer): ask once, "while using the app". Never blocks opening.
            if(!fineOk()&&!asked("shop")){askFine(REQ_SHOP,true);return;}
            if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED&&!asked("notify")){
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},REQ_NOTIFY);return;}
            if(fullScreenAsk())return;
            TaskSirenService.start(this);openErp();return;
        }
        if(!api.noticed()){noticeAgree.setEnabled(true);screen(notice);return;} // Google Play: before any location permission is asked
        stopService(new Intent(this,TaskSirenService.class)); // staff: DriverLocationService checks the alarm
        if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){
            if(shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)||!asked("fine"))
                askFine(REQ_FINE,true);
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
    private Uri erpLink(){Uri u=getIntent().getData();return u!=null&&"https".equals(u.getScheme())?u:null;}
    private void pageLocation(){
        screen(wait);change.setVisibility(View.GONE);
        status.setText("Allow location, then go back to the ERP page.");
        if(!fineOk()){
            if(shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)||!asked("page"))askFine(REQ_PAGE,false);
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
    /** withNotify: Android shows the location and the notification question one after the other, in one go. */
    private void askFine(int code,boolean withNotify){
        String coarse=Manifest.permission.ACCESS_COARSE_LOCATION,fine=Manifest.permission.ACCESS_FINE_LOCATION;
        boolean notify=withNotify&&Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED&&!asked("notify");
        requestPermissions(notify?new String[]{coarse,fine,Manifest.permission.POST_NOTIFICATIONS}:new String[]{coarse,fine},code);
    }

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
    /**
     * The location screen is Google Play's "prominent disclosure" for background location: shown to a tracked login
     * before Android's location permission, once per login. Only "Agree & Allow" goes on; "Not now" and Back close the app.
     * Saves the agreement time on the server first; without internet the notice stays.
     */
    private void agreeNotice(){
        noticeAgree.setEnabled(false);
        worker.execute(()->{
            String error=null;
            try{
                api.rpc("lwb_gps_agree",new JSONObject().put("p_device",Build.MANUFACTURER+" "+Build.MODEL+" · Android "+Build.VERSION.RELEASE));
                api.setNoticed();
            }catch(TrackingApi.HttpError ex){
                if(ex.status==400||ex.status==401||ex.status==403){api.clear();error="Login expired. Sign in again.";}
                else error="Could not save. Try again.";
            }catch(Exception ex){error="No internet. Try again.";}
            final String message=error;
            runOnUiThread(()->{if(isDestroyed())return;if(message!=null)Toast.makeText(this,message,Toast.LENGTH_LONG).show();check();});
        });
    }
    private void openErp(){
        // NEW_TASK is required: without it LauncherActivity restarts itself in a new task, the second
        // copy sees the first still alive, thinks the ERP is already open, and closes (app goes back to home).
        startActivity(new Intent(this,com.google.androidbrowserhelper.trusted.LauncherActivity.class)
            .setData(erpLink()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        finish();
    }

    private void signIn() {
        String e=email.getText().toString().trim(),p=password.getText().toString();
        hideKeyboard();
        if(e.isEmpty()||p.isEmpty()){loginError("Enter your mobile number (or email) and password.");return;}
        if(!agreeBox.isChecked()){loginError(getString(R.string.agree_first));return;}
        final int attempt=++attemptId;
        loginError(null);signIn.setEnabled(false);signIn.setText("Checking login…");
        worker.execute(()->{
            String error=null;
            try{api.login(e,p);api.setAgreed();}
            catch(java.io.IOException ex){error="No internet. Try again.";}
            catch(Exception ex){error=ex.getMessage();}
            final String message=error;
            runOnUiThread(()->{
                if(isDestroyed())return;
                signIn.setText(R.string.agree_sign_in);
                if(attempt!=attemptId)return;
                signIn.setEnabled(true);password.setText("");
                if(message!=null){loginError(message);return;}
                loginOpen=false;refreshed=false;check();
            });
        });
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants) {
        super.onRequestPermissionsResult(request,permissions,grants);
        if(request==REQ_PAGE&&grants.length>0&&!fineOk()&&shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)){finish();return;} // said no: back to the page
        check();
    }
    @Override protected void onDestroy(){if(dialog!=null)dialog.dismiss();worker.shutdown();super.onDestroy();}
}
