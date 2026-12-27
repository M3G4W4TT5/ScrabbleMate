# Danish blank lookup

The optional lookup in the local camera trial uses two separate compressed
data files. The guessing code is in `src/ocr/blanks.py`. No network access
is needed for play. Neither resource adjudicates a challenge.

* `da-cor.txt.gz` contains 353,475 Danish word forms from the
  [Danish list in FlandersBurger/scrabble-dictionary](https://github.com/FlandersBurger/scrabble-dictionary/blob/1a74285deec3508935a15d4693d59ce6a26a4375/da/cor.txt)
  (da 1.0.0, Git blob `a37159b16898df4ccf1f349b0ba8806c13a8c800`).
  The source uses Dansk Sprognævn's [COR 1.5.1.0](https://ordregister.dk/)
  and [describes its filtering and CC0 status](https://github.com/FlandersBurger/scrabble-dictionary/blob/1a74285deec3508935a15d4693d59ce6a26a4375/README.md).
  See [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
* `da-frequency.txt.gz` contains 48,566 counts derived from
  [FrequencyWords, Danish 2018 top 50,000](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/da/da_50k.txt)
  by Hermit Dave, using OpenSubtitles 2018
  (Git blob `39b5ed4551db1af22a7b7f9d8ba16439d85ab69b`).
  [Upstream content terms](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/README.md)
  and this adapted count file use [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Retain this attribution, identify changes and use the same licence
  when distributing adaptations of this file.

Both files were filtered to 2–15 letters in the Danish alphabet,
uppercased, encoded in UTF-8 and compressed. The two sources remain
separate. To reproduce them from the linked files, run
`python3 src/ocr/word_data.py /path/to/cor.txt /path/to/da_50k.txt`.
The importer checks source SHA-256 digests before conversion.
