#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把「附近美食共享工作簿.xlsx」（WPS 导出的美食总表）转成云数据库可导入的 JSON。

用法:
    python3 tools/xlsx2json.py /mnt/d/AIcode/附近美食共享工作簿.xlsx -o foods.json
    python3 tools/xlsx2json.py <xlsx> -o foods.json --extract-images tools/images

特点:
- 纯标准库，不需要 openpyxl
- 按表头名称匹配列，列顺序变了也能用
- WPS 内嵌图片(DISPIMG)自动映射到对应行，并按「记录ID」导出成文件
- 日期序列号(如 46313)转成 YYYY-MM-DD
- 价格是自由文本时，能唯一抽出数字就填 priceValue，抽不出或区间价格就只保留 priceText
- 空单元格不写入字段，绝不猜内容
"""
import argparse
import datetime
import json
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'

# 表头 -> 数据库字段
HEADER_MAP = {
    '记录ID': 'sourceRecordId',
    '餐厅名称': 'restaurantName',
    '推荐菜品': 'dishName',
    '真实图片': 'imageRaw',
    '菜品图片': 'imageRaw',
    '消费类型': 'mealType',
    '省份': 'province',
    '城市': 'district',
    '区县 / 商圈': 'district',
    '区县/商圈': 'district',
    '详细地址或附近地标': 'address',
    '地址/地标': 'address',
    '地址 / 地标': 'address',
    '详细地址': 'address',
    '纬度': 'latitude',
    '经度': 'longitude',
    '位置名称': 'locationName',
    '坐标系': 'coordinateSystem',
    '菜系 / 地方特色': 'cuisine',
    '菜系/地方特色': 'cuisine',
    '菜系': 'cuisine',
    '人均价格（元）': 'priceRaw',
    '人均价格(元)': 'priceRaw',
    '人均价格': 'priceRaw',
    '口味标签（多选）': 'tasteTags',
    '口味标签(多选)': 'tasteTags',
    '口味标签': 'tasteTags',
    '推荐理由': 'reason',
    '推荐人': 'recommender',
    '适用场景（多选）': 'scenes',
    '适用场景': 'scenes',
    '一人食友好程度': 'soloFriendly',
    '一人食友好度': 'soloFriendly',
    '就餐环境及社交舒适度': 'environment',
    '环境舒适度': 'environment',
    '注意事项': 'notes',
    '信息来源': 'source',
    '最近核实日期': 'verifiedAt',
    '核实状态': 'verificationStatus',
    '门店唯一键（辅助）': 'branchKey',
    '门店唯一键': 'branchKey',
}

MULTI_FIELDS = {'tasteTags', 'scenes'}
# 这些列只是中间值，不直接进数据库
INTERNAL_FIELDS = {'imageRaw', 'priceRaw', 'sourceRecordId'}
# 空值落库时的兜底
DEFAULTS = {
    'cuisine': '其他',
    'verificationStatus': '待核实',
    'source': '本人到店',
    'status': 'published',
    'reportCount': 0,
}

# 没有「最近核实日期」的行，createdAt 用导出当天，避免写死一个越来越旧的日期
TODAY = datetime.date.today().isoformat()
CN_NUM = {'零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5,
          '六': 6, '七': 7, '八': 8, '九': 9, '十': 10}


# --------------------------------------------------------------------------
# 读取
# --------------------------------------------------------------------------
def col_to_idx(col):
    idx = 0
    for ch in col:
        idx = idx * 26 + (ord(ch) - 64)
    return idx - 1


def read_sheet(xlsx_path, sheet_index=1):
    """返回二维列表（每行是 [cell, cell, ...]），缺列补空串。"""
    zf = zipfile.ZipFile(xlsx_path)

    shared = []
    if 'xl/sharedStrings.xml' in zf.namelist():
        root = ET.fromstring(zf.read('xl/sharedStrings.xml'))
        for si in root.findall(NS + 'si'):
            shared.append(''.join(t.text or '' for t in si.iter(NS + 't')))

    sheet_name = 'xl/worksheets/sheet%d.xml' % sheet_index
    root = ET.fromstring(zf.read(sheet_name))

    table = []
    for row in root.iter(NS + 'row'):
        values = {}
        for cell in row.findall(NS + 'c'):
            ref = cell.get('r') or ''
            m = re.match(r'[A-Z]+', ref)
            if not m:
                continue
            col = col_to_idx(m.group())
            ctype = cell.get('t')
            v = cell.find(NS + 'v')
            inline = cell.find(NS + 'is')
            if ctype == 's' and v is not None:
                val = shared[int(v.text)]
            elif ctype == 'inlineStr' and inline is not None:
                val = ''.join(t.text or '' for t in inline.iter(NS + 't'))
            else:
                val = v.text if v is not None else ''
            values[col] = (val or '').strip()
        if not values:
            table.append([])
            continue
        width = max(values) + 1
        table.append([values.get(i, '') for i in range(width)])
    return table


def find_header_row(table):
    for i, row in enumerate(table):
        if any((c or '').strip() == '餐厅名称' for c in row):
            return i
    return -1


# --------------------------------------------------------------------------
# WPS 内嵌图片 (DISPIMG) 解析
# --------------------------------------------------------------------------
def read_cell_images(xlsx_path):
    """返回 {DISPIMG_ID: 'xl/media/imageN.jpeg'}"""
    zf = zipfile.ZipFile(xlsx_path)
    if 'xl/cellimages.xml' not in zf.namelist():
        return {}

    rel_path = 'xl/_rels/cellimages.xml.rels'
    rel_map = {}
    if rel_path in zf.namelist():
        rels = zf.read(rel_path).decode('utf-8')
        for rid, target in re.findall(r'Id="([^"]+)"[^>]*?Target="([^"]+)"', rels):
            rel_map[rid] = 'xl/' + target.lstrip('/')

    xml = zf.read('xl/cellimages.xml').decode('utf-8')
    out = {}
    for block in re.findall(r'<xdr:pic>.*?</xdr:pic>', xml, re.S):
        name = re.search(r'name="([^"]+)"', block)
        embed = re.search(r'r:embed="([^"]+)"', block)
        if not name or not embed:
            continue
        media = rel_map.get(embed.group(1))
        if media:
            out[name.group(1)] = media
    return out


def dispimg_id(cell_value):
    m = re.search(r'DISPIMG\("([^"]+)"', cell_value or '')
    return m.group(1) if m else ''


def extract_images(xlsx_path, cell_images, row_image_map, out_dir):
    """把每行对应的图片导出为 <记录ID>.jpeg，返回 {记录ID: 相对文件名}"""
    os.makedirs(out_dir, exist_ok=True)
    zf = zipfile.ZipFile(xlsx_path)
    result = {}
    for record_id, media in row_image_map.items():
        if not media or media not in zf.namelist():
            continue
        ext = os.path.splitext(media)[1].lower() or '.jpeg'
        filename = '%s%s' % (record_id, ext)
        with open(os.path.join(out_dir, filename), 'wb') as f:
            f.write(zf.read(media))
        result[record_id] = filename
    return result


# --------------------------------------------------------------------------
# 值转换
# --------------------------------------------------------------------------
def split_multi(text):
    if not text:
        return []
    parts = re.split(r'[、,，/；;\n]+', text)
    return [p.strip() for p in parts if p.strip()][:10]


def excel_serial_to_date(value):
    """46313 -> 2026-10-18；已经是日期的字符串原样返回。"""
    s = str(value or '').strip()
    if not s:
        return ''
    if re.fullmatch(r'\d{5}(\.\d+)?', s):
        import datetime
        serial = int(float(s))
        base = datetime.date(1899, 12, 30)
        return (base + datetime.timedelta(days=serial)).isoformat()
    m = re.fullmatch(r'(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})', s)
    if m:
        return '%04d-%02d-%02d' % (int(m.group(1)), int(m.group(2)), int(m.group(3)))
    return s


def parse_price(text):
    """返回 (priceValue 或 None, priceText)。

    只有能唯一确定一个数字时才填 priceValue；区间、中文数字、含糊描述只留文本。
    """
    raw = str(text or '').strip()
    if not raw:
        return None, '价格待补充'

    numbers = re.findall(r'\d+(?:\.\d+)?', raw)
    value = None

    if len(numbers) == 1:
        value = float(numbers[0])
        if value.is_integer():
            value = int(value)
    elif len(numbers) > 1:
        value = None  # 区间价，不猜
    else:
        # 纯中文数字，如「不到五十」
        cn = re.sub(r'[^零一二两三四五六七八九十]', '', raw)
        if len(cn) == 1 and cn in CN_NUM:
            value = CN_NUM[cn]
        elif '十' in cn and len(cn) == 2:
            a, b = cn.split('十')
            if a in CN_NUM and (b == '' or b in CN_NUM):
                value = CN_NUM[a] * 10 + (CN_NUM[b] if b else 0)

    return value, raw


def clean(text, max_len):
    return str(text or '').strip()[:max_len]


# --------------------------------------------------------------------------
# 主转换
# --------------------------------------------------------------------------
def convert(xlsx_path, sheet_index=1, extract_images_to=None):
    table = read_sheet(xlsx_path, sheet_index)
    h = find_header_row(table)
    if h < 0:
        raise SystemExit('没找到表头行（需要包含「餐厅名称」）')

    header = table[h]
    col_map = {}
    unknown = []
    for idx, title in enumerate(header):
        title = (title or '').strip()
        if not title:
            continue
        field = HEADER_MAP.get(title)
        if field:
            col_map[idx] = field
        else:
            unknown.append(title)

    for title in unknown:
        print('[warn] 未识别的列，已忽略: %s' % title, file=sys.stderr)

    cell_images = read_cell_images(xlsx_path)
    records = []
    row_images = {}

    for row in table[h + 1:]:
        if not any((c or '').strip() for c in row):
            continue

        doc = {}
        record_id = ''
        for idx, field in col_map.items():
            val = row[idx].strip() if idx < len(row) else ''
            if not val:
                continue
            if field == 'sourceRecordId':
                record_id = val
            elif field in INTERNAL_FIELDS:
                doc[field] = val
            elif field in MULTI_FIELDS:
                items = split_multi(val)
                if items:
                    doc[field] = items
            else:
                doc[field] = val

        if not doc.get('restaurantName'):
            continue

        # 记录ID 只用来对齐图片，不进数据库
        doc.setdefault('sourceRecordId', record_id or '')
        record_id = doc['sourceRecordId'] or ('ROW%s' % (len(records) + 1))

        # 图片: DISPIMG -> media 文件
        image_media = cell_images.get(dispimg_id(doc.get('imageRaw', '')))
        if image_media:
            row_images[record_id] = image_media
        doc['imageFileID'] = ''

        # 价格
        price_value, price_text = parse_price(doc.get('priceRaw', ''))
        doc['priceValue'] = price_value
        doc['priceText'] = price_text

        # 日期：合法日期进 verifiedAt，写不出来的人话(如「八月初去的」)单独存
        raw_date = doc.get('verifiedAt', '')
        iso = excel_serial_to_date(raw_date)
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}', iso or ''):
            doc['verifiedAt'] = iso
        else:
            if raw_date:
                doc['verifiedNote'] = clean(raw_date, 40)
            doc['verifiedAt'] = ''

        # Excel 公式报错值直接丢掉
        if str(doc.get('branchKey', '')).startswith('#'):
            doc.pop('branchKey', None)

        # 兜底
        for key, val in DEFAULTS.items():
            if not doc.get(key):
                doc[key] = val
        doc['reportCount'] = 0
        doc['createdAt'] = (doc.get('verifiedAt') or TODAY) + 'T00:00:00.000Z'

        # 清理中间字段 + 截断长度
        doc.pop('imageRaw', None)
        doc.pop('priceRaw', None)
        for key in list(doc.keys()):
            if isinstance(doc[key], str) and key not in ('createdAt',):
                limit = {'restaurantName': 100, 'dishName': 200, 'reason': 1000,
                         'environment': 1000, 'notes': 1000, 'address': 120}.get(key, 200)
                doc[key] = clean(doc[key], limit)

        records.append(doc)

    exported = {}
    if extract_images_to:
        exported = extract_images(xlsx_path, cell_images, row_images, extract_images_to)

    return records, exported, row_images


def preserve_locations(records, previous):
    """表格没填坐标时，按稳定记录 ID 保留开发人员录入的位置。"""
    old_by_id = {str(item.get('sourceRecordId', '')): item for item in previous
                 if item.get('sourceRecordId')}
    count = 0
    for record in records:
        old = old_by_id.get(str(record.get('sourceRecordId', '')))
        # 记录 ID 被复用给另一家店时，不沿用原店位置。
        if not old or old.get('restaurantName') != record.get('restaurantName'):
            continue
        if 'latitude' in record or 'longitude' in record:
            continue
        if 'latitude' not in old or 'longitude' not in old:
            continue
        # 地址变更可能代表迁店，宁可待补充，也不要导航到旧店。
        if record.get('address') and record.get('address') != old.get('address'):
            continue
        for field in ('latitude', 'longitude', 'coordinateSystem', 'locationName', 'address'):
            if field in old:
                record[field] = old[field]
        count += 1
    return count


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('xlsx')
    parser.add_argument('-o', '--output', default='foods.json')
    parser.add_argument('--sheet', type=int, default=1)
    parser.add_argument('--pretty', action='store_true', help='输出 JSON 数组而不是 JSON Lines')
    parser.add_argument('--extract-images', metavar='DIR', default=None,
                        help='把 WPS 内嵌图片按记录ID导出到该目录')
    parser.add_argument('--image-map', default=None, help='把 记录ID->文件名 映射写成 JSON')
    args = parser.parse_args()

    records, exported, row_images = convert(args.xlsx, args.sheet, args.extract_images)

    # 必须先读取再覆盖，防止重新导表抹掉本地补录的店铺坐标。
    if os.path.exists(args.output):
        with open(args.output, 'r', encoding='utf-8') as f:
            raw_previous = f.read().strip()
        previous = (json.loads(raw_previous) if raw_previous.startswith('[')
                    else [json.loads(line) for line in raw_previous.splitlines() if line.strip()])
        kept = preserve_locations(records, previous)
        if kept:
            print('已保留开发人员补录的位置：%d 条（按记录ID和店名匹配）' % kept)

    with open(args.output, 'w', encoding='utf-8') as f:
        if args.pretty:
            json.dump(records, f, ensure_ascii=False, indent=2)
        else:
            for doc in records:
                f.write(json.dumps(doc, ensure_ascii=False) + '\n')

    print('转换完成：%d 条记录 -> %s' % (len(records), args.output))

    with_image = sum(1 for d in records if d.get('sourceRecordId') in row_images)
    no_price = sum(1 for d in records if d.get('priceValue') is None)
    print('有图片的行：%d / %d' % (with_image, len(records)))
    print('价格无法确定数值(只保留文本)：%d 条' % no_price)

    if args.extract_images:
        print('图片导出：%d 张 -> %s' % (len(exported), args.extract_images))
    if args.image_map:
        with open(args.image_map, 'w', encoding='utf-8') as f:
            json.dump(exported, f, ensure_ascii=False, indent=2)
        print('图片映射 -> %s' % args.image_map)

    if records:
        print('\n示例记录：')
        print(json.dumps(records[0], ensure_ascii=False, indent=2)[:600])


if __name__ == '__main__':
    main()
