import type { Value } from "./values";

export interface ComponentSchema {
  props: Record<string, Value>;
  colors: string[];
  /** Event name to its parameter names, in order. */
  events: Record<string, string[]>;
  methods: string[];
}

const visible = { Width: -1, Height: -1, Visible: true };
const font = { FontSize: 14, FontBold: false, FontItalic: false, FontTypeface: "0" };
const arrangement: ComponentSchema = {
  props: { ...visible, AlignHorizontal: 1, AlignVertical: 1, BackgroundColor: 0, Image: "" },
  colors: ["BackgroundColor"], events: {}, methods: [],
};
const sprite = { X: 0, Y: 0, Z: 1, Speed: 0, Heading: 0, Interval: 100, Enabled: true, Visible: true };
const spriteEvents = {
  Touched: ["x", "y"], TouchDown: ["x", "y"], TouchUp: ["x", "y"],
  Dragged: ["startX", "startY", "prevX", "prevY", "currentX", "currentY"],
  EdgeReached: ["edge"], CollidedWith: ["other"], NoLongerCollidingWith: ["other"],
};
const spriteMethods = ["MoveTo", "MoveIntoBounds", "Bounce", "CollidingWith", "PointInDirection", "PointTowards"];

export const SCHEMA: Record<string, ComponentSchema> = {
  Form: {
    props: {
      Width: -2, Height: -2, Title: "", TitleVisible: true, AppName: "", BackgroundColor: 0, BackgroundImage: "",
      AlignHorizontal: 1, AlignVertical: 1, Scrollable: false, Theme: "Classic", ScreenOrientation: "unspecified",
      Sizing: "Responsive", ShowListsAsJson: true, ShowStatusBar: true, ActionBar: false, AboutScreen: "", Icon: "",
      PrimaryColor: 0, PrimaryColorDark: 0, AccentColor: 0, VersionCode: 1, VersionName: "1.0",
    },
    colors: ["BackgroundColor", "PrimaryColor", "PrimaryColorDark", "AccentColor"],
    events: { Initialize: [] }, methods: [],
  },
  HorizontalArrangement: arrangement,
  VerticalArrangement: arrangement,
  Label: {
    props: { ...visible, ...font, Text: "", TextAlignment: 0, TextColor: 0, BackgroundColor: 0, HasMargins: true },
    colors: ["TextColor", "BackgroundColor"], events: {}, methods: [],
  },
  Button: {
    props: { ...visible, ...font, Text: "", TextAlignment: 1, TextColor: 0, BackgroundColor: 0, Enabled: true, Image: "", Shape: 0, ShowFeedback: true },
    colors: ["TextColor", "BackgroundColor"],
    events: { Click: [], LongClick: [], TouchDown: [], TouchUp: [] }, methods: [],
  },
  TextBox: {
    props: { ...visible, ...font, Text: "", Hint: "", TextAlignment: 0, TextColor: 0, BackgroundColor: 0, Enabled: true, MultiLine: false, NumbersOnly: false, ReadOnly: false },
    colors: ["TextColor", "BackgroundColor"],
    events: { GotFocus: [], LostFocus: [], TextChanged: [] }, methods: ["HideKeyboard", "RequestFocus"],
  },
  Image: {
    props: { ...visible, Picture: "", AlternateText: "", Clickable: false, RotationAngle: 0, ScalePictureToFit: false },
    colors: [], events: { Click: [] }, methods: [],
  },
  Canvas: {
    props: { ...visible, BackgroundColor: 0, BackgroundImage: "", PaintColor: 0, LineWidth: 2, FontSize: 14, TextAlignment: 1, TapThreshold: 15, ExtendMovesOutsideCanvas: false },
    colors: ["BackgroundColor", "PaintColor"],
    events: {
      Touched: ["x", "y", "touchedAnySprite"], TouchDown: ["x", "y"], TouchUp: ["x", "y"],
      Dragged: ["startX", "startY", "prevX", "prevY", "currentX", "currentY", "draggedAnySprite"],
    },
    methods: ["Clear", "DrawPoint", "DrawCircle", "DrawLine", "DrawText"],
  },
  ImageSprite: {
    props: { ...sprite, Width: -1, Height: -1, Picture: "", Rotates: true },
    colors: [], events: spriteEvents, methods: spriteMethods,
  },
  Ball: {
    props: { ...sprite, Radius: 5, PaintColor: 0, OriginAtCenter: false },
    colors: ["PaintColor"], events: spriteEvents, methods: spriteMethods,
  },
  Clock: {
    props: { TimerInterval: 1000, TimerEnabled: true, TimerAlwaysFires: true }, colors: [], events: { Timer: [] },
    methods: ["SystemTime", "Now", "Year", "Month", "DayOfMonth", "Hour", "Minute", "Second", "Duration"],
  },
  Sound: { props: { Source: "", MinimumInterval: 500 }, colors: [], events: {}, methods: ["Play", "Stop", "Pause", "Resume", "Vibrate"] },
  TinyDB: { props: { Namespace: "TinyDB1" }, colors: [], events: {}, methods: ["StoreValue", "GetValue", "GetTags", "ClearTag", "ClearAll"] },
  Notifier: {
    props: { BackgroundColor: 0, TextColor: 0, NotifierLength: 1 }, colors: ["BackgroundColor", "TextColor"],
    events: { AfterChoosing: ["choice"], AfterTextInput: ["response"], ChoosingCanceled: [], TextInputCanceled: [] },
    methods: ["ShowAlert", "ShowMessageDialog", "ShowChooseDialog", "ShowTextDialog", "LogInfo", "LogWarning", "LogError"],
  },
};

const BLACK = -16777216;
const WHITE = -1;
for (const [type, prop, value] of [
  ["Form", "BackgroundColor", WHITE], ["Canvas", "BackgroundColor", WHITE], ["Canvas", "PaintColor", BLACK],
  ["Ball", "PaintColor", BLACK], ["Notifier", "BackgroundColor", -12303292], ["Notifier", "TextColor", WHITE],
] as const) SCHEMA[type]!.props[prop] = value;
