# Third-party notices

Luma references protocols and adapts portions from the following MIT projects. They are not installed as runtime dependencies.

## jumpogpo/locket-api

Source: https://github.com/jumpogpo/locket-api

```text
MIT License

Copyright (c) 2026 locket-api contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## leanhminh2104/locketlam

Source: https://github.com/leanhminh2104/locketlam

```text
MIT License

Copyright (c) 2026 LAMDev x DaLyMMO.com

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```


## Public caption and frame references

Caption preset text, emoji and palettes in `public/caption-library.js` were matched to the user-supplied reference using the public catalog at https://locket.elingo.app/locket/caption-presets on 2026-12-08.

`public/frame-library.json` records eleven public PNG frame URLs from https://khunglocket.com/api/gallery, checked on 2026-12-08 for a square aspect ratio and a transparent center. The original images remain on `img.nodns.vn`; the app loads only these listed URLs through a bounded local image endpoint. The gallery links to the source. The source sites did not expose a blanket redistribution license; this change does not bundle their image files. Account or membership restricted frame lists were not accessed.


### Public frame libraries imported 2026-12-08

- Khung Locket: all 169 public gallery original files from https://khunglocket.com/api/gallery (https://khunglocket.com). 152 square transparent borders are offered as ordinary photo overlays; the other source files are retained separately.
- Freehihi: all 224 public original PNG photobooth frames from https://photo.freehihi.com/api/images (https://photo.freehihi.com/frames), original files at cdn.freehihi.com. Native aspect ratios and photo windows are preserved.
- Source attribution and original URLs are retained in the corresponding JSON manifests. Downloading a public file does not establish a blanket redistribution license. No protected or members-only galleries were accessed.
- WebP delivery assets and thumbnails are derived from these originals. New everyday caption phrases are local additions; the 38 original reference caption presets retain their original IDs and colors.


18 khung do người dùng yêu cầu từ https://khunglocket.com/giai#vote (12/12/2026): giữ nguồn gốc trong metadata của từng khung; 11 khung ảnh đơn và 7 khung Photobooth, tối ưu WebP và thumbnail cục bộ. Quyền đối với nội dung thuộc tác giả tương ứng.
