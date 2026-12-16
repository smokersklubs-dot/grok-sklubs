package app.sklubot.widgets

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SklubotWidgetsModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("SklubotWidgets")
        Function("writeWidgetSnapshot") { value: String? ->
            val ctx = appContext.reactContext
            if (ctx == null || (value != null && value.toByteArray(Charsets.UTF_8).size > 4096)) false
            else SummaryWidget.write(ctx, value)
        }
    }
}
