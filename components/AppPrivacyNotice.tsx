/** Factual app supplement, including when the main policy was edited in Admin. */
export default function AppPrivacyNotice() {
  return <section aria-labelledby="app-privacy" className="wg-prose mx-auto max-w-3xl px-5 py-10 sm:px-8">
    <h2 id="app-privacy" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Travel app privacy</h2>
    <p className="mt-3 text-sm text-stone-500">Updated December 7, 2026</p>
    <h3 className="mt-6 text-xl font-semibold">Your personal travel wallet</h3>
    <p className="mt-3">Boarding passes, hotel confirmations and tickets added to the personal wallet are saved by the app on that device. They are not uploaded to our servers or shared with your travel group. The personal wallet does not provide cloud sync. Shared itinerary attachments are separate and keep their own access permissions.</p>
    <p className="mt-3">You can remove personal files from the wallet. Signing out clears the personal wallet in that app or browser on that device. Clearing app data or removing the app can also remove those files.</p>
    <h3 className="mt-6 text-xl font-semibold">Trip codes and group conversations</h3>
    <p className="mt-3">A valid trip code opens the shared itinerary and its group conversations. Keep the code private: anyone who has it can open the shared trip. Chat display names are chosen by travelers and are not verified identities.</p>
    <p className="mt-3">Group messages and display names are stored on our servers so the people on the trip can read them. A signed participant cookie remembers your chat identity on that device. Each trip channel keeps its latest 500 messages; conversations do not expire automatically when the travel dates end. Revoking a trip code closes access through that code.</p>
    <p className="mt-3">To request access to or deletion of your information, use the contact details in this privacy policy. Removing a personal wallet file is separate from removing a shared itinerary attachment or a group message.</p>
    <h3 className="mt-6 text-xl font-semibold">App permissions</h3>
    <p className="mt-3">The White Glove Itineraries app, both the Android app (version 1.0.2 and later) and the travel app in your browser, asks for a device permission only when you use a feature that needs it. You can say no, or turn a permission off later in your phone or browser settings. The rest of the app keeps working.</p>
    <p className="mt-3"><strong>Microphone.</strong> The app asks for the microphone only when you tap to record a voice note in a trip conversation, and it records only while you are recording. A voice note you send is stored on our servers with the trip&rsquo;s group messages so the people on that trip can play it, and it follows the same rules as other group messages.</p>
    <p className="mt-3"><strong>Location.</strong> The app asks for your location only when you choose to share a place in a trip conversation. Your device&rsquo;s position is used to center the map so you can pick the spot. The app does not track your location in the background. Only the place you choose to send is shared with the trip and stored with its group messages. The map and place search are provided by Google Maps, so Google receives those map and search requests under its own privacy policy.</p>
    <p className="mt-3"><strong>Camera.</strong> The app does not use your camera. You can still attach photos or videos that are already on your device to a trip conversation.</p>
  </section>;
}
