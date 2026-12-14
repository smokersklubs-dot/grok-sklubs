import AppIntents
import Foundation
import SwiftUI
import UIKit
import WidgetKit

// Same version and 15-minute expiry as mobile/src/widgetSummary.ts. No network or account token.
private struct WidgetSummary: Decodable {
  let version: Int
  let running: Int
  let waiting: Int
  let unread: Int
  let portraits: [String]
  let updatedAt: Double

  var expires: Date { Date(timeIntervalSince1970: updatedAt / 1000 + 900) }
  static func read(at date: Date) -> WidgetSummary? {
    guard let bundle = Bundle.main.bundleIdentifier,
          let defaults = UserDefaults(suiteName: "group.\(bundle)"),
          let raw = defaults.string(forKey: "sklubot.widget.summary.v1"),
          raw.utf8.count <= 4096,
          let value = try? JSONDecoder().decode(WidgetSummary.self, from: Data(raw.utf8)),
          value.version == 1, value.running >= 0, value.waiting >= 0, value.unread >= 0,
          value.portraits.count <= 3,
          value.portraits.allSatisfy({ $0.count <= 64 && $0.range(of: "^[a-z]+-[a-z-]+$", options: .regularExpression) != nil }),
          value.updatedAt.isFinite, value.updatedAt / 1000 <= date.timeIntervalSince1970 + 60,
          value.expires > date else { return nil }
    return value
  }
}

@available(iOS 17.0, *)
enum SklubotShortcut: String, AppEnum {
  case bots, tasks, inbox, notifications
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Shortcut"
  static var caseDisplayRepresentations: [Self: DisplayRepresentation] = [
    .bots: "Companions", .tasks: "Tasks", .inbox: "Approvals", .notifications: "Notifications"
  ]
  var title: LocalizedStringKey {
    switch self {
    case .bots: return "Companions"
    case .tasks: return "Tasks"
    case .inbox: return "Approvals"
    case .notifications: return "Notifications"
    }
  }
  var symbol: String {
    switch self {
    case .bots: return "bubble.left"
    case .tasks: return "list.bullet"
    case .inbox: return "hand.raised"
    case .notifications: return "bell"
    }
  }
  var url: URL { URL(string: "sklubot://widget/\(rawValue)")! }
}

@available(iOS 17.0, *)
struct SklubotWidgetConfiguration: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "SKLUBOT shortcuts"
  static var description = IntentDescription("Choose the shortcuts on your widget.")
  @Parameter(title: "First shortcut", default: .bots) var first: SklubotShortcut
  @Parameter(title: "Second shortcut", default: .tasks) var second: SklubotShortcut
}

@available(iOS 17.0, *)
private struct SummaryEntry: TimelineEntry {
  let date: Date
  let summary: WidgetSummary?
  let first: SklubotShortcut
  let second: SklubotShortcut
}

@available(iOS 17.0, *)
private struct SummaryProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> SummaryEntry {
    SummaryEntry(date: .now, summary: nil, first: .bots, second: .tasks)
  }
  func snapshot(for configuration: SklubotWidgetConfiguration, in context: Context) async -> SummaryEntry {
    let now = Date()
    return SummaryEntry(date: now, summary: WidgetSummary.read(at: now), first: configuration.first, second: configuration.second)
  }
  func timeline(for configuration: SklubotWidgetConfiguration, in context: Context) async -> Timeline<SummaryEntry> {
    let current = await snapshot(for: configuration, in: context)
    if let summary = current.summary {
      let stale = SummaryEntry(date: summary.expires, summary: nil, first: current.first, second: current.second)
      return Timeline(entries: [current, stale], policy: .after(summary.expires))
    }
    return Timeline(entries: [current], policy: .after(current.date.addingTimeInterval(1800)))
  }
}

@available(iOS 17.0, *)
private struct SummaryView: View {
  let entry: SummaryEntry
  @Environment(\.widgetFamily) private var family

  private func portrait(_ id: String) -> some View {
    Group {
      if let image = UIImage(named: "companion-\(id)-96", in: .main, compatibleWith: nil) {
        Image(uiImage: image).resizable().scaledToFit()
      } else {
        Image(systemName: "sparkles").resizable().scaledToFit().padding(8)
      }
    }
    .frame(width: family == .systemSmall ? 31 : 36, height: family == .systemSmall ? 31 : 36)
    .accessibilityHidden(true)
  }

  private func metric(_ value: Int, _ label: LocalizedStringKey) -> some View {
    HStack(spacing: 5) {
      Text(value, format: .number).font(.system(.title3, design: .rounded).weight(.semibold)).monospacedDigit()
      Text(label).font(.caption).lineLimit(1).minimumScaleFactor(0.7)
    }.privacySensitive()
  }

  private func shortcutLabel(_ shortcut: SklubotShortcut) -> some View {
    Label(shortcut.title, systemImage: shortcut.symbol)
      .font(.caption.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
      .frame(maxWidth: .infinity, minHeight: 30)
      .background(.secondary.opacity(0.12), in: Capsule())
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text("SKLUBOT").font(.caption.weight(.bold)).tracking(1)
      if let summary = entry.summary {
        HStack(spacing: 3) {
          ForEach(Array(summary.portraits.enumerated()), id: \.offset) { _, id in portrait(id) }
        }.privacySensitive()
        if family == .systemSmall {
          metric(summary.running, "Working")
          metric(summary.waiting, "Waiting")
        } else {
          HStack { metric(summary.running, "Working"); Spacer(minLength: 2); metric(summary.waiting, "Waiting") }
          metric(summary.unread, "Unread messages")
        }
        if family == .systemLarge {
          Text("Last sync").font(.caption).foregroundStyle(.secondary)
          Text(Date(timeIntervalSince1970: summary.updatedAt / 1000), style: .relative).font(.caption).foregroundStyle(.secondary)
        }
      } else {
        Spacer(minLength: 2)
        Text("Open SKLUBOT to refresh").font(.subheadline.weight(.medium))
        Spacer(minLength: 2)
      }
      Spacer(minLength: 0)
      if family == .systemSmall {
        shortcutLabel(entry.first)
      } else {
        HStack(spacing: 8) {
          Link(destination: entry.first.url) { shortcutLabel(entry.first) }
          Link(destination: entry.second.url) { shortcutLabel(entry.second) }
        }
      }
    }
    .containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
    .widgetURL(entry.first.url)
  }
}

@available(iOS 17.0, *)
struct SklubotSummaryWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "SklubotSummary", intent: SklubotWidgetConfiguration.self, provider: SummaryProvider()) { entry in
      SummaryView(entry: entry)
    }
    .configurationDisplayName("SKLUBOT activity")
    .description("Follow your companions and open your favourite shortcuts.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}
