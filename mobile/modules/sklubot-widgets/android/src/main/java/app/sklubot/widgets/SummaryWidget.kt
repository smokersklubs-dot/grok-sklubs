package app.sklubot.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date

/** Same minimal snapshot as iOS, no network/credentials. OS may delay refresh: always show last sync. */
class SummaryWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { render(context, manager, it) }
    }
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        render(context, manager, id)
    }
    companion object {
        private const val PREFS = "sklubot_widget_summary"
        private const val KEY = "snapshot_v1"
        private const val TTL = 15 * 60 * 1000L
        private val idPattern = Regex("^[a-z]+-[a-z-]+$")
        private data class Snapshot(val running:Int,val waiting:Int,val unread:Int,val portraits:List<String>,val at:Long)
        private fun read(context:Context):Snapshot? = try {
            val raw=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getString(KEY,null)
            if (raw==null || raw.toByteArray(Charsets.UTF_8).size>4096) null else {
                val j=JSONObject(raw)
                val now=System.currentTimeMillis()
                val at=j.getLong("updatedAt")
                val running=j.getInt("running")
                val waiting=j.getInt("waiting")
                val unread=j.getInt("unread")
                val arr=j.getJSONArray("portraits")
                if(j.getInt("version")!=1 || at<=0 || at>now+60_000 || now-at>=TTL ||
                    running<0 || waiting<0 || unread<0 || arr.length()>3) null
                else {
                    val faces=(0 until arr.length()).map { arr.getString(it) }
                    if(faces.any { it.length>64 || !idPattern.matches(it) }) null
                    else Snapshot(running,waiting,unread,faces,at)
                }
            }
        } catch (_:Exception) { null }

        fun write(context:Context,value:String?):Boolean {
            val edit=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit()
            if(value==null)edit.remove(KEY) else edit.putString(KEY,value)
            // Synchronize account clearing before updating RemoteViews.
            if(!edit.commit())return false
            val manager=AppWidgetManager.getInstance(context)
            val ids=manager.getAppWidgetIds(ComponentName(context,SummaryWidget::class.java))
            ids.forEach { render(context,manager,it) }
            return true
        }
        private fun route(context:Context,id:Int,path:String):PendingIntent? {
            val launch=context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
            launch.action=Intent.ACTION_VIEW
            launch.data=Uri.parse("sklubot://widget/"+path)
            launch.flags=Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            return PendingIntent.getActivity(context,id,launch,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        private fun render(context:Context,manager:AppWidgetManager,id:Int) {
            val v=RemoteViews(context.packageName,R.layout.sk_widget_summary)
            val snapshot=read(context)
            val width=manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH,180)
            val max=if(width>=250)3 else 1
            val faces=listOf(R.id.sk_face1,R.id.sk_face2,R.id.sk_face3)
            faces.forEachIndexed { index,viewId ->
                val key=snapshot?.portraits?.getOrNull(index)?.takeIf{index<max}
                val bitmap=if(key==null)null else try {
                    context.assets.open("sklubot_widget_portraits/"+key+".webp").use { BitmapFactory.decodeStream(it) }
                }catch(_:Exception){null}
                v.setViewVisibility(viewId,if(bitmap!=null)View.VISIBLE else View.GONE)
                if(bitmap!=null)v.setImageViewBitmap(viewId,bitmap)
            }
            if(snapshot==null) {
                v.setTextViewText(R.id.sk_metrics,context.getString(R.string.sk_widget_refresh))
                v.setTextViewText(R.id.sk_time,"")
            }else{
                v.setTextViewText(R.id.sk_metrics,context.getString(R.string.sk_widget_metrics,snapshot.running,snapshot.waiting))
                val time=DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(Date(snapshot.at))
                v.setTextViewText(R.id.sk_time,context.getString(R.string.sk_widget_sync,time))
            }
            route(context,id,"tasks")?.let { v.setOnClickPendingIntent(R.id.sk_tasks,it) }
            route(context,id,"notifications")?.let { v.setOnClickPendingIntent(R.id.sk_notifications,it) }
            route(context,id,"bots")?.let { v.setOnClickPendingIntent(R.id.sk_widget_root,it) }
            manager.updateAppWidget(id,v)
        }
    }
}
