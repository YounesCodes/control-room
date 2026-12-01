#include <Carbon/Carbon.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static void fail(const char *message) { fprintf(stderr, "%s\n", message); exit(1); }
static TISInputSourceRef source(const char *identifier) {
  CFArrayRef sources = TISCreateInputSourceList(NULL, true);
  if (!sources) fail("Could not enumerate native input sources");
  TISInputSourceRef found = NULL;
  for (CFIndex index = 0; index < CFArrayGetCount(sources); index++) {
    TISInputSourceRef item = (TISInputSourceRef)CFArrayGetValueAtIndex(sources, index);
    CFStringRef id = (CFStringRef)TISGetInputSourceProperty(item, kTISPropertyInputSourceID);
    char text[1024];
    if (id && CFStringGetCString(id, text, sizeof(text), kCFStringEncodingUTF8) && !strcmp(text, identifier)) { found = item; CFRetain(found); break; }
  }
  CFRelease(sources);
  if (!found) fail("The requested native input source is not installed");
  return found;
}
static CGEventFlags flags_from(int argc, char **argv, int first) {
  CGEventFlags flags = 0;
  for (int index = first; index < argc; index++) {
    if (!strcmp(argv[index], "command")) flags |= kCGEventFlagMaskCommand;
    else if (!strcmp(argv[index], "shift")) flags |= kCGEventFlagMaskShift;
    else if (!strcmp(argv[index], "control")) flags |= kCGEventFlagMaskControl;
    else if (!strcmp(argv[index], "option")) flags |= kCGEventFlagMaskAlternate;
    else fail("Unknown modifier name");
  }
  return flags;
}
static int enabled(TISInputSourceRef item) {
  CFBooleanRef value = (CFBooleanRef)TISGetInputSourceProperty(item, kTISPropertyInputSourceIsEnabled);
  return value && CFBooleanGetValue(value);
}
static int key_for(const UCKeyboardLayout *layout, UniChar expected, int dead) {
  const UInt32 modifiers[] = {0, shiftKey >> 8, optionKey >> 8, (shiftKey | optionKey) >> 8};
  for (size_t modifier = 0; modifier < 4; modifier++) for (UInt16 key = 0; key < 128; key++) {
    UInt32 state = 0; UniChar result[8]; UniCharCount count = 0;
    OSStatus status = UCKeyTranslate(layout, key, kUCKeyActionDown, modifiers[modifier], LMGetKbdType(), 0, &state, 8, &count, result);
    if (status != noErr) continue;
    if (dead) {
      if (!state) continue;
      status = UCKeyTranslate(layout, 14, kUCKeyActionDown, 0, LMGetKbdType(), 0, &state, 8, &count, result);
    } else if (state) continue;
    if (status == noErr && count == 1 && result[0] == expected) {
      printf("{\"key\":%u,\"shift\":%s,\"option\":%s}", key, (modifiers[modifier] & (shiftKey >> 8)) ? "true" : "false", (modifiers[modifier] & (optionKey >> 8)) ? "true" : "false");
      return 1;
    }
  }
  return 0;
}
int main(int argc, char **argv) {
  if (argc < 2) fail("Expected desktop, key, click, doubleclick, current, enabled, select, disable, or keys");
  if (!strcmp(argv[1], "desktop")) {
    // Synthetic keys and clicks need an unlocked console session and Accessibility approval.
    CFDictionaryRef session = CGSessionCopyCurrentDictionary();
    CFBooleanRef locked = session ? (CFBooleanRef)CFDictionaryGetValue(session, CFSTR("CGSSessionScreenIsLocked")) : NULL;
    printf("{\"session\":%s,\"locked\":%s,\"accessibility\":%s}\n", session ? "true" : "false", locked && CFBooleanGetValue(locked) ? "true" : "false", AXIsProcessTrusted() ? "true" : "false");
    if (session) CFRelease(session);
    return 0;
  }
  // HID events need only Accessibility approval; System Events scripting also needs Automation.
  if (!strcmp(argv[1], "key")) {
    if (argc < 3) fail("Expected a virtual key code and optional modifier names");
    CGEventFlags flags = flags_from(argc, argv, 3);
    CGEventSourceRef origin = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    for (int down = 1; down >= 0; down--) {
      CGEventRef event = CGEventCreateKeyboardEvent(origin, (CGKeyCode)atoi(argv[2]), down);
      if (!event) fail("Could not create the native key event");
      CGEventSetFlags(event, flags);
      CGEventPost(kCGHIDEventTap, event);
      CFRelease(event);
      usleep(30000);
    }
    if (origin) CFRelease(origin);
    return 0;
  }
  if (!strcmp(argv[1], "click")) {
    if (argc < 5) fail("Expected global x and y coordinates, a button, and optional modifier names");
    CGPoint point = CGPointMake(atof(argv[2]), atof(argv[3]));
    int right = !strcmp(argv[4], "right");
    CGEventFlags flags = flags_from(argc, argv, 5);
    CGEventType pressed = right ? kCGEventRightMouseDown : kCGEventLeftMouseDown;
    CGEventType released = right ? kCGEventRightMouseUp : kCGEventLeftMouseUp;
    CGEventSourceRef origin = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    const CGEventType types[] = {kCGEventMouseMoved, pressed, released};
    for (int index = 0; index < 3; index++) {
      CGEventRef event = CGEventCreateMouseEvent(origin, types[index], point, right ? kCGMouseButtonRight : kCGMouseButtonLeft);
      if (!event) fail("Could not create the native mouse event");
      CGEventSetFlags(event, flags);
      if (index) CGEventSetIntegerValueField(event, kCGMouseEventClickState, 1);
      CGEventPost(kCGHIDEventTap, event);
      CFRelease(event);
      usleep(60000);
    }
    if (origin) CFRelease(origin);
    return 0;
  }
  if (!strcmp(argv[1], "doubleclick")) {
    if (argc != 4) fail("Expected global x and y coordinates");
    CGPoint point = CGPointMake(atof(argv[2]), atof(argv[3]));
    for (int click = 1; click <= 2; click++) for (int down = 1; down >= 0; down--) {
      CGEventRef event = CGEventCreateMouseEvent(NULL, down ? kCGEventLeftMouseDown : kCGEventLeftMouseUp, point, kCGMouseButtonLeft);
      if (!event) fail("Could not create the native mouse event");
      CGEventSetIntegerValueField(event, kCGMouseEventClickState, click);
      CGEventPost(kCGHIDEventTap, event);
      CFRelease(event);
      usleep(30000);
    }
    return 0;
  }
  if (!strcmp(argv[1], "current")) {
    TISInputSourceRef item = TISCopyCurrentKeyboardInputSource();
    char text[1024];
    CFStringRef id = (CFStringRef)TISGetInputSourceProperty(item, kTISPropertyInputSourceID);
    if (!id || !CFStringGetCString(id, text, sizeof(text), kCFStringEncodingUTF8)) fail("Current source ID is unavailable");
    puts(text); CFRelease(item); return 0;
  }
  if (!strcmp(argv[1], "keys")) {
    TISInputSourceRef item = TISCopyCurrentKeyboardLayoutInputSource();
    CFDataRef data = (CFDataRef)TISGetInputSourceProperty(item, kTISPropertyUnicodeKeyLayoutData);
    if (!data) fail("The selected source has no native Unicode key map");
    const UCKeyboardLayout *layout = (const UCKeyboardLayout *)CFDataGetBytePtr(data);
    printf("{\"grave\":"); if (!key_for(layout, 0x00e8, 0)) fail("The Italian map has no direct e-grave key");
    printf(",\"acute\":"); if (!key_for(layout, 0x00e9, 1)) fail("The Italian map has no dead-key e-acute sequence");
    puts("}"); CFRelease(item); return 0;
  }
  if (argc != 3) fail("Expected one input-source identifier");
  TISInputSourceRef item = source(argv[2]);
  OSStatus status = noErr;
  if (!strcmp(argv[1], "enabled")) printf("%d\n", enabled(item));
  else if (!strcmp(argv[1], "select")) {
    if (!enabled(item)) status = TISEnableInputSource(item);
    if (status == noErr) status = TISSelectInputSource(item);
  } else if (!strcmp(argv[1], "disable")) status = TISDisableInputSource(item);
  else fail("Unknown input-source operation");
  CFRelease(item);
  if (status != noErr) { fprintf(stderr, "Input-source operation failed: %d\n", (int)status); return 1; }
  return 0;
}
