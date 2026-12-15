import ActivityKit
import SwiftUI
import WidgetKit
import UIKit

/*
 * L177 — what the Live Activity shows: the bot's name, the current step (or what it waits for), the elapsed time and a
 * « Stop » link that opens the app, which asks before stopping (sklubot://stop/<bot>?thread=<n>, App.tsx).
 * Written from Apple's documentation, not compiled here (no Mac) and not seen on a device:
 * - ActivityConfiguration / DynamicIsland regions:
 *   https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities
 * - Link and widgetURL in a Live Activity (a tap opens the app at that URL): same page, "Add deep links".
 * - Text(_:style: .timer) counts up from a past date: https://developer.apple.com/documentation/swiftui/text/datestyle/timer
 * All words come from the app (attributes, already in the person's language): nothing to translate here.
 */
@main
struct SklubotLiveBundle: WidgetBundle {
  var body: some Widget {
    SklubotTaskLiveActivity()
    if #available(iOS 17.0, *) {
      SklubotSummaryWidget()
    }
  }
}

private let brand = Color(red: 0xe2 / 255, green: 0x55 / 255, blue: 0x2d / 255)
private let waitColor = Color(red: 0xc2 / 255, green: 0x7c / 255, blue: 0x0e / 255)

private func started(_ s: SklubotTaskAttributes.ContentState) -> Date { Date(timeIntervalSince1970: s.startedAt) }
private func stepText(_ c: ActivityViewContext<SklubotTaskAttributes>) -> String {
  if !c.state.step.isEmpty { return c.state.step }
  return c.state.awaiting ? c.attributes.waitingLabel : c.attributes.runningLabel
}

/// Images are generated from the exact official 96px portraits at prebuild. No remote load,
/// no substitute character, no looping animation. The system animates genuine content changes.
private struct CompanionPortrait: View {
  let context: ActivityViewContext<SklubotTaskAttributes>
  let size: CGFloat
  let compact: Bool

  private var portrait: UIImage? {
    guard let id = context.state.companionId,
          id.range(of: "^[a-z]+-[a-z-]+$", options: .regularExpression) != nil,
          id.count <= 64 else { return nil }
    return UIImage(named: "companion-\(id)-\(compact ? 54 : 96)", in: .main, compatibleWith: nil)
  }

  var body: some View {
    ZStack(alignment: .bottomTrailing) {
      if let image = portrait {
        Image(uiImage: image).resizable().scaledToFit()
          .frame(width: size, height: size)
        if context.state.awaiting {
          Image(systemName: "exclamationmark.circle.fill")
            .font(.system(size: max(9, size * 0.35), weight: .semibold))
            .foregroundColor(waitColor)
            .background(Circle().fill(.black))
        }
      } else {
        Image(systemName: context.state.awaiting ? "hand.raised.fill" : "sparkles")
          .foregroundColor(context.state.awaiting ? waitColor : brand)
          .font(.system(size: size * 0.7))
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}

/// One group activity, compact and expanded, no private task text or bot names.
private struct TeamFace {
  let id: String
  let mood: String
  var waiting: Bool { mood == "surprised" }
}
private func isTeam(_ c: ActivityViewContext<SklubotTaskAttributes>) -> Bool { c.attributes.botId == "__team__" }
private func teamFaces(_ c: ActivityViewContext<SklubotTaskAttributes>) -> [TeamFace] {
  guard !c.isStale else { return [] }
  return (c.state.teamPortraits ?? "").split(separator: "|").prefix(3).compactMap { part in
    let fields = part.split(separator: ":")
    guard fields.count == 2, fields[0].count <= 64,
          fields[0].range(of: "^[a-z]+-[a-z-]+$", options: .regularExpression) != nil,
          fields[1] == "think" || fields[1] == "surprised" else { return nil }
    return TeamFace(id: String(fields[0]), mood: String(fields[1]))
  }
}
private struct TeamPortrait: View {
  let face: TeamFace
  let size: CGFloat
  let px: Int
  private var image: UIImage? {
    UIImage(named: "companion-\(face.id)-\(face.mood)-\(px)", in: .main, compatibleWith: nil)
      ?? UIImage(named: "companion-\(face.id)-\(px)", in: .main, compatibleWith: nil)
  }
  var body: some View {
    ZStack(alignment: .bottomTrailing) {
      if let image { Image(uiImage: image).resizable().scaledToFit() }
      else { Image(systemName: "person.crop.circle").resizable().scaledToFit().foregroundColor(.secondary) }
      if face.waiting {
        Image(systemName: "exclamationmark.circle.fill")
          .font(.system(size: max(8, size * 0.32), weight: .semibold))
          .foregroundColor(waitColor)
          .background(Circle().fill(.black))
      }
    }.frame(width: size, height: size).accessibilityHidden(true)
  }
}
private struct TeamFacesView: View {
  let context: ActivityViewContext<SklubotTaskAttributes>
  let compact: Bool
  var body: some View {
    let faces = Array(teamFaces(context).prefix(compact ? 1 : 3))
    HStack(spacing: compact ? 1 : 3) {
      if faces.isEmpty { Image(systemName: context.isStale ? "clock" : "sparkles").foregroundColor(.secondary) }
      ForEach(faces.indices, id: \.self) { i in
        TeamPortrait(face: faces[i], size: compact ? 18 : 28, px: compact ? 54 : 96)
      }
    }.privacySensitive()
  }
}
private struct TeamMetrics: View {
  let context: ActivityViewContext<SklubotTaskAttributes>
  var compact = false
  var body: some View {
    if context.isStale {
      if compact { Image(systemName: "clock") }
      else { Text("Open SKLUBOT to refresh").font(.caption).lineLimit(2) }
    } else if compact {
      Text((context.state.teamRunning ?? 0) + (context.state.teamWaiting ?? 0), format: .number)
        .font(.caption2.monospacedDigit()).foregroundColor(context.state.awaiting ? waitColor : .primary).privacySensitive()
    } else {
      HStack(spacing: 8) {
        Label { Text(context.state.teamRunning ?? 0, format: .number) + Text(" ") + Text("Working") } icon: { Image(systemName: "sparkles") }
        Label { Text(context.state.teamWaiting ?? 0, format: .number) + Text(" ") + Text("Waiting") } icon: { Image(systemName: "hand.raised") }
          .foregroundColor(context.state.awaiting ? waitColor : .secondary)
      }.font(.caption).lineLimit(1).minimumScaleFactor(0.65).privacySensitive()
    }
  }
}

struct StopLink: View {
  let context: ActivityViewContext<SklubotTaskAttributes>
  var body: some View {
    if let url = URL(string: context.attributes.stopUrl) {
      Link(destination: url) {
        Label(context.attributes.stopLabel, systemImage: "stop.fill")
          .font(.footnote.weight(.semibold))
          .padding(.horizontal, 12).padding(.vertical, 6)
          .background(Capsule().fill(brand.opacity(0.18)))
          .foregroundColor(brand)
      }
      .accessibilityLabel(Text("\(context.attributes.stopLabel) — \(context.attributes.botName)"))
    }
  }
}

struct LockScreenView: View {
  let context: ActivityViewContext<SklubotTaskAttributes>
  var body: some View {
    if isTeam(context) {
      HStack(spacing: 12) {
        TeamFacesView(context: context, compact: false)
        VStack(alignment: .leading, spacing: 5) {
          Text("SKLUBOT").font(.headline)
          TeamMetrics(context: context)
        }
        Spacer(minLength: 0)
        Image(systemName: "chevron.right").foregroundColor(.secondary)
      }.padding(14)
    } else {
    HStack(alignment: .center, spacing: 12) {
      CompanionPortrait(context: context, size: 32, compact: false)
      VStack(alignment: .leading, spacing: 2) {
        Text(context.attributes.botName).font(.headline).lineLimit(1).privacySensitive()
        Text(stepText(context)).font(.subheadline).foregroundColor(.secondary).lineLimit(2).privacySensitive()
        HStack(spacing: 6) {
          Text(started(context.state), style: .timer).font(.caption.monospacedDigit())
          if context.state.steps > 0 { Text("· \(context.state.steps)").font(.caption).foregroundColor(.secondary) }
        }
      }
      Spacer(minLength: 8)
      StopLink(context: context)
    }
    .padding(14)
    }
  }
}

struct SklubotTaskLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: SklubotTaskAttributes.self) { context in
      LockScreenView(context: context)
        .widgetURL(URL(string: isTeam(context) ? "sklubot://widget/tasks" : "sklubot://bot/\(context.attributes.botId)"))
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          if isTeam(context) { TeamFacesView(context: context, compact: false) }
          else { HStack(spacing: 4) {
            CompanionPortrait(context: context, size: 28, compact: false)
            Text(context.attributes.botName).font(.headline).lineLimit(1).privacySensitive()
          } }
        }
        DynamicIslandExpandedRegion(.trailing) {
          if isTeam(context) { Text("SKLUBOT").font(.caption.weight(.semibold)) }
          else { Text(started(context.state), style: .timer).font(.body.monospacedDigit()).frame(maxWidth: 70) }
        }
        DynamicIslandExpandedRegion(.bottom) {
          if isTeam(context) { TeamMetrics(context: context) }
          else { HStack {
            Text(stepText(context)).font(.subheadline).lineLimit(2).privacySensitive()
            Spacer(minLength: 8)
            StopLink(context: context)
          } }
        }
      } compactLeading: {
        if isTeam(context) { TeamFacesView(context: context, compact: true) }
        else { CompanionPortrait(context: context, size: 18, compact: true) }
      } compactTrailing: {
        if isTeam(context) { TeamMetrics(context: context, compact: true) }
        else { Text(started(context.state), style: .timer).font(.caption2.monospacedDigit()).frame(maxWidth: 44) }
      } minimal: {
        if isTeam(context) { TeamFacesView(context: context, compact: true) }
        else { CompanionPortrait(context: context, size: 18, compact: true) }
      }
      .widgetURL(URL(string: isTeam(context) ? "sklubot://widget/tasks" : "sklubot://bot/\(context.attributes.botId)"))
    }
  }
}
