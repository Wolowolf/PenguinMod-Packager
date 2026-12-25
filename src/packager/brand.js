/*
These values control branding strings throughout the packager.

APP_NAME is the packager's name (its window, and the licence texts in packaged games).

CREATED_WITH is the name in the first line of a packaged game ("Created with …").

COPYRIGHT_NOTICE is the copyright notice of the TurboWarp Packager, which this packager is based on. It must stay in
packaged games.

ACCENT_COLOR is a color used in various parts of the interface and as the default value for the accent
color option. It should be a 6-character hex color (#123abc)
*/

module.exports = {
  APP_NAME: '2D Cure Packager',
  CREATED_WITH: '2D Cure',
  COPYRIGHT_NOTICE: `Copyright (C) 2021-2022 Thomas Weber

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.`,
  ACCENT_COLOR: '#00c3ff',
};
